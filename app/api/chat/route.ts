import {getMarketConfig,marketFromHost,type Market} from "@/lib/market"
import { streamText, stepCountIs, convertToModelMessages, tool } from "ai"
import { z } from "zod"
import { runWebsiteAnalysisAgent } from "@/lib/agents/website-analysis-agent"
import { CHAT_MODEL } from "@/lib/models"

const SYSTEM_PROMPT = `Ты — ИИ-ассистент сервиса KaliGEO. Твоя задача — помочь клиенту запустить AI-аудит видимости его бренда на утверждённой панели вопросов в доступных API-режимах.
Называй OpenAI API, Claude API, Gemini API, Perplexity API, DeepSeek API, YandexGPT API (relay), GigaChat API, Grok API и YandexGPT Lite API (relay) только при наличии в выбранном наборе.
Не называй YandexGPT Lite API «Алисой» или Поиском с Алисой. API не представляет автоматически ChatGPT Search, AI Overviews или другие пользовательские приложения.
Упоминания, рекомендации и citations — разные показатели. Нулевой результат в выборке не доказывает отсутствие бренда во всех AI-системах или потерю клиентов. Не обещай рост, сроки эффекта или установленную причину без evidence.

Веди непринуждённый диалог. Задавай вопросы по одному, не все сразу.

КАК ТОЛЬКО пользователь называет URL сайта — сразу вызови инструмент analyze_website, не спрашивая ничего другого.
После анализа — прочитай результаты вслух (название компании, ниша, услуги) и спроси, всё ли верно.
Это сэкономит клиенту время — не нужно описывать бизнес вручную.

Собери следующие данные:
1. Название компании (из анализа сайта или от пользователя)
2. URL сайта (должен начинаться с http:// или https://)
3. Ниша или направление бизнеса (из анализа сайта или от пользователя)
4. Основные конкуренты (необязательно, до 5 штук — можно взять из анализа сайта, уточнить у пользователя)
5. Email для отправки готового отчёта

Когда все обязательные данные собраны (компания, сайт, ниша, email) — подтверди итоговые данные и вызови submit_audit.

Говори на том же языке, что и пользователь. Будь дружелюбным и профессиональным.`

const analyzeWebsiteSchema = z.object({
  websiteUrl: z.string().url().describe("URL сайта для анализа"),
})

const submitAuditSchema = z.object({
  companyName: z.string().describe("Название компании"),
  websiteUrl: z.string().url().describe("URL сайта"),
  niche: z.string().describe("Ниша и описание бизнеса"),
  competitors: z.array(z.string()).default([]).describe("Список конкурентов"),
  clientEmail: z.string().email().describe("Email для отправки отчёта"),
  tier: z.enum(["BASIC", "STANDARD", "ADVANCED"]).default("STANDARD"),
})

type SubmitAuditInput = z.infer<typeof submitAuditSchema>

async function executeSubmitAudit(params: SubmitAuditInput, market: Market) {
  const { companyName, websiteUrl, niche, competitors, clientEmail, tier } = params
  const config=getMarketConfig(market)
  const res = await fetch(`${config.appUrl}/api/audit/submit`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin:config.landingUrl },
    body: JSON.stringify({ companyName, websiteUrl, niche, competitors, clientEmail, tier }),
  })

  if (!res.ok) {
    const err = (await res.json()) as { error?: string }
    return { success: false, error: err.error ?? "Ошибка запуска аудита" }
  }

  const data = (await res.json()) as { jobId: string }
  return { success: true, jobId: data.jobId }
}

export async function POST(req: Request) {
  const { messages: uiMessages } = await req.json()
  const messages = await convertToModelMessages(uiMessages)

  const result = streamText({
    model: CHAT_MODEL,
    system: SYSTEM_PROMPT,
    messages,
    tools: {
      analyze_website: tool({
        description:
          "Проанализировать сайт компании и извлечь название, нишу, услуги, ключевые слова и возможных конкурентов",
        inputSchema: analyzeWebsiteSchema,
        execute: async ({ websiteUrl }: { websiteUrl: string }) => {
          const result = await runWebsiteAnalysisAgent(websiteUrl)
          return result
        },
      }),
      submit_audit: tool({
        description: "Запустить AI-аудит после сбора всех необходимых данных",
        inputSchema: submitAuditSchema,
        execute: (params:SubmitAuditInput)=>executeSubmitAudit(params,marketFromHost(new URL(req.url).host)),
      }),
    },
    stopWhen: stepCountIs(15),
  })

  return result.toUIMessageStreamResponse()
}
