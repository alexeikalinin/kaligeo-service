import { PLATFORM_NAMES } from "./platform-labels"
import { EVIDENCE_RULES } from "../analysis/query-methodology"
import { generateText } from "ai"
import { getActionPlanModel } from "../models"
import type { WeakPoint } from "../analysis/weak-points-checker"
import type { PlatformScore } from "../analysis/calculate-scores"

export interface ActionItem {
  title: string
  description: string
  effort: "low" | "medium" | "high"
  impact: "low" | "medium" | "high"
}

export interface ActionPlan {
  "30d": ActionItem[]
  "60d": ActionItem[]
  "90d": ActionItem[]
}

export async function generateActionPlan(
  companyName: string,
  niche: string,
  weakPoints: WeakPoint[],
  platformScores: Record<string, PlatformScore>,
  overallScore: number,
  tier: "BASIC" | "STANDARD" | "ADVANCED" = "STANDARD",
  verifiedEvidence?: unknown
): Promise<ActionPlan> {
  const model = getActionPlanModel(tier)

  // Basic — план не генерируем
  if (!model) return { "30d": [], "60d": [], "90d": [] }

  const weakPointsSummary = weakPoints.map((w) => `- ${w.title}: ${w.description}`).join("\n")
  const scoresSummary = Object.values(platformScores)
    .map((s) => `${PLATFORM_NAMES[s.platform] ?? s.platform}: ${s.score}/100; упоминания: ${s.mentionCount}/${s.totalQueries} ответов${s.totalQueries > 0 ? ` (${Math.round(100 * s.mentionCount / s.totalQueries)}%)` : " (не измерено)"}`)
    .join("\n")

  // API relay: низкий индекс не объясняет причину отсутствия.
  const alisaScore = platformScores["ALISA"]?.score ?? platformScores["Alisa"]?.score ?? platformScores["alisa"]?.score ?? null
  const alisaContext = alisaScore !== null && alisaScore < 40
    ? `\nYandexGPT Lite API (relay): ${alisaScore}/100 в данной выборке. Не выводи техническую причину из низкого скора; предложи проверки по ответам и подтвержденным фактам. Локальные каталоги рекомендуй только релевантному бизнесу, без гарантий цитирования.`
    : ""

  // Фреймворк 5 типов запросов: подсказываем агенту
  const queryTypesContext = `
Типы запросов для AI-видимости (охватывай все 5 типов в плане):
- Категорийные: "лучший X", "топ сервисов" — попасть в списки
- Коммерческие: "цена", "купить", "тариф" — быть в коммерческих рекомендациях
- Проблемные: "как сделать", "решение" — стать ответом на проблему
- Сравнительные: "X vs Y", "что лучше" — попасть в сравнения
- Брендовые: прямые запросы с названием бренда — управлять нарративом`

  const prompt = `${EVIDENCE_RULES}
Проверки сайта: ${JSON.stringify(verifiedEvidence ?? "Не проверено")}. Если Wikipedia найдена, не предлагай создать существующую статью.
Ты эксперт по AI-видимости брендов (GEO — Generative Engine Optimization). Создай приоритизированный 30/60/90-дневный план действий.

Компания: ${companyName}
Ниша: ${niche}
Общий AI Score: ${overallScore}/100
${alisaContext}

Scores по платформам:
${scoresSummary}

Слабые места:
${weakPointsSummary}
${queryTypesContext}

Верни JSON строго в формате:
{
  "30d": [{"title": "...", "description": "...", "effort": "low|medium|high", "impact": "low|medium|high"}],
  "60d": [...],
  "90d": [...]
}

Правила:
- 30d: первоочередные подтверждённые исправления или проверки гипотез, до 5 пунктов
- 60d: следующие контентные и технические проверки, до 4 пунктов
- 90d: следующие гипотезы по источникам и контенту, до 3 пунктов. Не заполняй квоту без основания.
- Конкретно под нишу компании, не общие советы
- Фокус на AI-видимости (GEO), не классическом SEO
- Не выдавай API-замер YandexGPT Lite за проверку приложения Алиса или Поиска Яндекса. Низкий индекс сам по себе не обосновывает специфичные для платформы правки.
- Сроки 30/60/90 дней — очередность работ, не сроки гарантированного роста. Для каждого пункта укажи проверяемое основание и повторную GEO-метрику; непроверенную причину обозначь как гипотезу.
- На русском языке`

  const { text } = await generateText({ model, prompt, maxOutputTokens: 2000 })

  const jsonMatch = text.match(/\{[\s\S]*\}/)
  if (!jsonMatch) throw new Error("Failed to parse action plan JSON")

  return JSON.parse(jsonMatch[0]) as ActionPlan
}
