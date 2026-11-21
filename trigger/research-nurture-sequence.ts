import {getMarketConfig,type Market} from "../lib/market"
import { task, wait } from "@trigger.dev/sdk/v3"
import { Resend } from "resend"
import { prisma } from "../lib/prisma"

function getResend() {
  return new Resend(process.env.RESEND_API_KEY ?? "re_placeholder")
}

const PDF_URL = () => process.env.RESEARCH_PDF_URL ?? ""

export interface ResearchNurturePayload {
  leadId: string
  market: Market
  email: string
  companyName: string
}

export const researchNurtureSequence = task({
  id: "send-research-nurture-sequence",
  maxDuration: 900_000, // ~10 дней
  retry: { maxAttempts: 1 },

  run: async ({ leadId, email, companyName, market }: ResearchNurturePayload) => {
    if(!market)throw Error("Market is required for nurture sequence")
    const config=getMarketConfig(market)
    const scanUrl = `${config.appUrl}?utm_source=research-nurture&utm_medium=email`
    const auditUrl = `${config.appUrl}/pricing?utm_source=research-nurture&utm_medium=email`
    const unsub = `${config.appUrl}/api/leads/unsubscribe?leadId=${leadId}`

    // Письмо 1 — немедленно: PDF + мягкий CTA
    await getResend().emails.send({
      from: config.fromEmail,
      to: email,
      subject: "Состояние GEO в России 2026 — ваш PDF",
      html: letter1({ companyName, pdfUrl: PDF_URL(), scanUrl, unsub }),
    })

    // Письмо 2 — +2 дня: данные по отрасли из исследования
    await wait.for({ days: 2 })
    const lead2 = await prisma.lead.findUnique({ where: { id: leadId } })
    if (!lead2 || lead2.status === "UNSUBSCRIBED") return
    await getResend().emails.send({
      from: config.fromEmail,
      to: email,
      subject: "78% компаний невидимы в AI-поиске. Что делают оставшиеся 22%",
      html: letter2({ companyName, scanUrl, unsub }),
    })

    // Письмо 3 — +4 дня: прямой push на freemium
    await wait.for({ days: 4 })
    const lead3 = await prisma.lead.findUnique({ where: { id: leadId } })
    if (!lead3 || lead3.status === "UNSUBSCRIBED") return
    await getResend().emails.send({
      from: config.fromEmail,
      to: email,
      subject: `2 минуты — и вы знаете свой AI Score`,
      html: letter3({ companyName, scanUrl, unsub }),
    })

    // Письмо 4 — +7 дней: конкурентный угол + urgency
    await wait.for({ days: 7 })
    const lead4 = await prisma.lead.findUnique({ where: { id: leadId } })
    if (!lead4 || lead4.status === "UNSUBSCRIBED") return
    await getResend().emails.send({
      from: config.fromEmail,
      to: email,
      subject: `Пока ${companyName} читает — конкуренты действуют`,
      html: letter4({ companyName, auditUrl, unsub }),
    })
  },
})

// ── Обёртка ──────────────────────────────────────────────────────────────────

function emailWrapper(content: string, unsub: string) {
  return `<!DOCTYPE html><html lang="ru">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
<div style="max-width:580px;margin:40px auto;background:#fafaf7;border:1px solid #e8e8e3;border-radius:12px;overflow:hidden;">
  <div style="background:#0f1115;padding:20px 32px;">
    <span style="font-family:'Courier New',monospace;font-weight:700;font-size:14px;color:#fafaf7;letter-spacing:0.08em;text-transform:uppercase;">KaliGEO</span>
  </div>
  <div style="padding:32px;">
    ${content}
  </div>
  <div style="padding:16px 32px;border-top:1px solid #e8e8e3;">
    <p style="font-size:11px;color:#9ca3af;margin:0;line-height:1.6;">
      KaliGEO · AI Search Visibility · ${new URL(unsub).hostname.replace(/^app\./, "")}<br>
      Вы получили это письмо потому что скачали исследование на сайте.<br>
      <a href="${unsub}" style="color:#9ca3af;">Отписаться от рассылки</a>
    </p>
  </div>
</div>
</body></html>`
}

// ── Письмо 1: PDF + мягкий CTA ───────────────────────────────────────────────

function letter1({ companyName, pdfUrl, scanUrl, unsub }: {
  companyName: string
  pdfUrl: string
  scanUrl: string
  unsub: string
}) {
  const name = companyName || "Коллега"
  const downloadBtn = pdfUrl
    ? `<a href="${pdfUrl}" style="display:inline-block;background:#a3e635;color:#0f1115;border-radius:8px;padding:13px 28px;font-size:15px;font-weight:700;text-decoration:none;">Скачать PDF →</a>`
    : `<p style="color:#6b7280;font-size:14px;">PDF готовится — пришлём ссылку в течение дня.</p>`

  return emailWrapper(`
    <p style="font-family:Georgia,serif;font-size:22px;font-weight:400;color:#0f1115;margin:0 0 16px;">
      Состояние GEO в России 2026
    </p>
    <p style="font-size:15px;color:#374151;line-height:1.7;margin:0 0 20px;">
      ${name}, ваше исследование готово.
    </p>
    <div style="background:#f9fafb;border-radius:10px;padding:20px;margin:0 0 24px;">
      <p style="font-size:13px;font-weight:600;color:#111827;margin:0 0 12px;">Что внутри:</p>
      ${[
        "Средний AI Visibility Score по 12 отраслям — кто лидирует, кто в аутсайдерах",
        "Направления проверки отсутствия бренда в API-ответах",
        "Почему позиции в Google ≠ упоминания в AI — и что с этим делать",
        "Практический чеклист: 10 шагов для роста AI-видимости",
        "Сравнение API-режимов YandexGPT и OpenAI с учётом условий замера",
      ].map(item => `<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid #e5e7eb;">
        <span style="color:#a3e635;font-weight:700;flex-shrink:0;">→</span>
        <span style="font-size:13px;color:#374151;">${item}</span>
      </div>`).join("")}
    </div>
    <div style="text-align:center;margin:0 0 24px;">
      ${downloadBtn}
    </div>
    <hr style="border:none;border-top:1px solid #e8e8e3;margin:0 0 20px;">
    <p style="font-size:14px;color:#6b7280;line-height:1.7;margin:0 0 12px;">
      Пока читаете исследование — узнайте, как <strong style="color:#374151;">${name}</strong>
      упоминается на выбранной панели в доступных API-режимах. Ответы приложений могут отличаться.
    </p>
    <a href="${scanUrl}" style="font-size:14px;color:#0f1115;text-decoration:underline;text-underline-offset:3px;">
      Проверить свою компанию бесплатно →
    </a>
  `, unsub)
}

// ── Письмо 2: данные по отраслям ─────────────────────────────────────────────

function letter2({ companyName, scanUrl, unsub }: { companyName: string; scanUrl: string; unsub: string }) {
  const name = companyName || "Коллега"
  return emailWrapper(`
    <p style="font-family:'Courier New',monospace;font-size:11px;color:#9ca3af;text-transform:uppercase;letter-spacing:.08em;margin:0 0 12px;">День 2 · Данные из исследования</p>
    <p style="font-family:Georgia,serif;font-size:21px;font-weight:400;color:#0f1115;margin:0 0 16px;line-height:1.3;">
      Что нужно проверить перед выводами об AI-видимости?
    </p>
    <p style="font-size:15px;color:#374151;line-height:1.7;margin:0 0 20px;">
      Доля упоминаний относится к конкретной панели вопросов и режиму измерения. Без сопоставимого набора и исходных ответов переносить её на все компании нельзя.
    </p>
    <p style="font-size:14px;color:#374151;font-weight:600;margin:0 0 12px;">Три направления проверки; их причинный эффект не установлен:</p>
    ${[
      ["Schema.org разметка", "Проверьте соответствие разметки фактам страницы. Её наличие или отсутствие не доказывает причину упоминания бренда."],
      ["Присутствие на авторитетных площадках", "Изучите native citations и ссылки сохранённых ответов. Совместное появление бренда и URL не доказывает поддержку утверждения."],
      ["Контент в формате «вопрос-ответ»", "Сопоставьте релевантные вопросы и доказательные ответы. Универсального формата или лимита слов, гарантирующего цитирование, нет."],
    ].map(([title, desc]) => `
      <div style="background:#fef9f0;border-left:3px solid #f59e0b;padding:14px 16px;margin:0 0 12px;border-radius:0 8px 8px 0;">
        <p style="margin:0 0 6px;font-size:14px;font-weight:600;color:#111827;">${title}</p>
        <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.55;">${desc}</p>
      </div>`).join("")}
    <p style="font-size:14px;color:#374151;line-height:1.7;margin:20px 0 0;">
      Хотите узнать, какие из этих элементов есть у <strong>${name}</strong>
      — и какие отсутствуют? Бесплатный скан покажет ваш AI Score
      и первого конкурента, который вас опережает.
    </p>
    <div style="margin:24px 0 0;text-align:center;">
      <a href="${scanUrl}" style="display:inline-block;background:#0f1115;color:white;border-radius:8px;padding:13px 28px;font-size:15px;font-weight:600;text-decoration:none;">
        Проверить ${name} бесплатно →
      </a>
    </div>
  `, unsub)
}

// ── Письмо 3: прямой push на freemium ────────────────────────────────────────

function letter3({ companyName, scanUrl, unsub }: { companyName: string; scanUrl: string; unsub: string }) {
  const name = companyName || "вашу компанию"
  return emailWrapper(`
    <p style="font-family:'Courier New',monospace;font-size:11px;color:#9ca3af;text-transform:uppercase;letter-spacing:.08em;margin:0 0 12px;">День 4 · Пора проверить</p>
    <p style="font-family:Georgia,serif;font-size:21px;font-weight:400;color:#0f1115;margin:0 0 16px;line-height:1.3;">
      2 минуты — и вы знаете, где стоит ${name} в AI-поиске
    </p>
    <p style="font-size:15px;color:#374151;line-height:1.7;margin:0 0 20px;">
      Вы уже знаете из исследования, как выглядит рынок в целом.
      Следующий шаг — узнать конкретно про <strong>${name}</strong>.
    </p>
    <div style="background:#f9fafb;border-radius:12px;padding:20px;margin:0 0 24px;">
      <p style="font-size:13px;font-weight:600;color:#111827;margin:0 0 14px;">Что покажет бесплатный скан:</p>
      ${[
        "Ваш AI Visibility Score (0–100) — реальные данные, не оценка",
        "Как часто название встречается на выбранной панели API-ответов",
        "Кто из конкурентов опережает вас в AI — первый результат бесплатно",
        "Ключевые слабые места — что именно мешает AI вас находить",
      ].map(item => `<div style="display:flex;gap:10px;align-items:flex-start;padding:5px 0;">
        <span style="color:#22c55e;font-weight:700;flex-shrink:0;margin-top:1px;">✓</span>
        <span style="font-size:13px;color:#374151;line-height:1.5;">${item}</span>
      </div>`).join("")}
    </div>
    <p style="font-size:13px;color:#6b7280;margin:0 0 20px;">
      Скан занимает 2–3 минуты. Регистрация не нужна — только URL сайта.
    </p>
    <div style="text-align:center;">
      <a href="${scanUrl}" style="display:inline-block;background:#0f1115;color:white;border-radius:8px;padding:14px 32px;font-size:16px;font-weight:700;text-decoration:none;">
        Запустить бесплатный скан →
      </a>
    </div>
  `, unsub)
}

// ── Письмо 4: конкурентный угол + urgency ────────────────────────────────────

function letter4({ companyName, auditUrl, unsub }: { companyName: string; auditUrl: string; unsub: string }) {
  const name = companyName || "вашей компании"
  return emailWrapper(`
    <p style="font-family:'Courier New',monospace;font-size:11px;color:#9ca3af;text-transform:uppercase;letter-spacing:.08em;margin:0 0 12px;">День 7 · Последнее письмо серии</p>
    <p style="font-family:Georgia,serif;font-size:21px;font-weight:400;color:#0f1115;margin:0 0 16px;line-height:1.3;">
      ${name}: следующий шаг — сопоставимый замер
    </p>
    <p style="font-size:15px;color:#374151;line-height:1.7;margin:0 0 20px;">
      Без повторных сопоставимых замеров нельзя утверждать, что правки закрепили бренд в ответах. Проверьте одинаковые вопросы, API-режимы, сущности и полноту ответов.
    </p>
    <p style="font-size:14px;color:#374151;line-height:1.7;margin:0 0 12px;">
      Даже наблюдаемый разрыв упоминаний не доказывает влияние разметки, источников или формата контента. Такие объяснения нужно проверять отдельно.
    </p>
    <p style="font-size:14px;color:#374151;line-height:1.7;margin:0 0 24px;">
      Аудит KaliGEO покажет результаты ${name} на выбранной панели доступных API-режимов, сохранённые ответы и направления проверки. План работ не гарантирует рост или срок эффекта.
    </p>
    <div style="text-align:center;margin:0 0 16px;">
      <a href="${auditUrl}" style="display:inline-block;background:#0f1115;color:white;border-radius:8px;padding:14px 32px;font-size:16px;font-weight:700;text-decoration:none;">
        Запустить полный аудит →
      </a>
    </div>
    <p style="font-size:12px;color:#9ca3af;text-align:center;margin:0;">
      Это последнее письмо в этой серии. Если понадобится — ${new URL(unsub).hostname.replace(/^app\./, "")} всегда доступен.
    </p>
  `, unsub)
}
