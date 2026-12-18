import { escapeHtml } from "../lib/report/download-utils"
import { task, wait } from "@trigger.dev/sdk/v3"
import { Resend } from "resend"
import { prisma } from "../lib/prisma"
import { getMarketConfig, emailSenderHeader, type Market } from "../lib/market"

function getResend() {
  return new Resend(process.env.RESEND_API_KEY ?? "re_placeholder")
}

function auditLink(appUrl: string, scanId: string, emailNum: number) {
  return `${appUrl}/pricing?scanId=${encodeURIComponent(scanId)}&utm_source=email&utm_medium=email&utm_campaign=freemium&utm_content=email${emailNum}`
}

function unsubLink(appUrl: string, scanId: string) {
  return `${appUrl}/api/freemium/unsubscribe?scanId=${scanId}`
}

export interface FreemiumSequencePayload {
  scanId: string
  email: string
}

export const freemiumSequence = task({
  id: "send-freemium-sequence",
  maxDuration: 700_000,
  retry: { maxAttempts: 1 },

  run: async ({ scanId, email }: FreemiumSequencePayload) => {
    const scan = await prisma.freemiumScan.findUnique({ where: { id: scanId } })
    if (!scan) return

    // Self-heal: guarantee emailCaptured is set before we rely on it for the
    // +24h/+72h/... checkpoints below. Upstream callers (contact-scan,
    // freemium/email route) already try to set this, but if that write was
    // ever lost/raced, we'd otherwise silently stop after Email 1.
    if (!scan.emailCaptured) {
      await prisma.freemiumScan.update({ where: { id: scanId }, data: { emailCaptured: email } })
      scan.emailCaptured = email
    }

    const { companyName, previewScore, niche } = scan
    const { landingUrl, appUrl, fromEmail } = getMarketConfig((scan.market as Market) ?? "ru")
    const from = emailSenderHeader(fromEmail)
    const previewUrl = `${appUrl}/preview/${scanId}?utm_source=email&utm_medium=email&utm_campaign=freemium&utm_content=email1`
    const unsub = unsubLink(appUrl, scanId)
    const scoreEmoji = previewScore >= 60 ? "🟢" : previewScore >= 30 ? "🟡" : "🔴"

    type PS = { score: number; mentionCount: number; totalQueries: number }
    const platformScores = (scan.platformScores ?? {}) as Record<string, PS>

    // Email 1 — сразу: результат скана
    await getResend().emails.send({
      from,
      to: email,
      subject: `${scoreEmoji} KaliGEO: ${companyName} — score ${previewScore}/100 · экспресс-выборка API`,
      html: emailTemplate1({ companyName:escapeHtml(companyName), previewScore, previewUrl, auditUrl: auditLink(appUrl, scanId, 1), unsub, platformScores }),
    })

    // Email 2 — +24ч: образовательный
    await wait.for({ hours: 24 })
    if (!(await prisma.freemiumScan.findUnique({ where: { id: scanId } }))?.emailCaptured) return
    await getResend().emails.send({
      from,
      to: email,
      subject: `${companyName}: три направления проверки AI-видимости`,
      html: emailTemplate2({ companyName:escapeHtml(companyName), niche:escapeHtml(niche), auditUrl: auditLink(appUrl, scanId, 2), unsub }),
    })

    // Email 3 — +72ч: конкуренты
    await wait.for({ hours: 72 })
    const scan3 = await prisma.freemiumScan.findUnique({ where: { id: scanId } })
    if (!scan3?.emailCaptured) return
    const competitors3 = (scan3 as { suggestedCompetitors?: string[] }).suggestedCompetitors ?? []
    await getResend().emails.send({
      from,
      to: email,
      subject: `${companyName}: как проверить предполагаемые альтернативы`,
      html: emailTemplate3({ companyName:escapeHtml(companyName), niche, previewScore, auditUrl: auditLink(appUrl, scanId, 3), unsub, suggestedCompetitors: competitors3.map(escapeHtml) }),
    })

    // Email 4 — +48ч (6й день): urgency
    await wait.for({ hours: 48 })
    if (!(await prisma.freemiumScan.findUnique({ where: { id: scanId } }))?.emailCaptured) return
    await getResend().emails.send({
      from,
      to: email,
      subject: `${companyName}: следующий шаг после быстрой проверки`,
      html: emailTemplate4({ companyName:escapeHtml(companyName), previewScore, auditUrl: auditLink(appUrl, scanId, 4), unsub }),
    })

    // Email 5 — +8 дней (14й день): re-engagement
    await wait.for({ days: 8 })
    if (!(await prisma.freemiumScan.findUnique({ where: { id: scanId } }))?.emailCaptured) return
    await getResend().emails.send({
      from,
      to: email,
      subject: `${companyName}: как меняется AI-видимость в вашей нише`,
      html: emailTemplate5({ companyName:escapeHtml(companyName), niche:escapeHtml(niche), landingUrl, auditUrl: auditLink(appUrl, scanId, 5), unsub }),
    })
  },
})

// ── Helpers ──────────────────────────────────────────────────────────────────

function emailWrapper(content: string, unsub: string) {
  return `<!DOCTYPE html><html><body style="font-family:-apple-system,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#1a1a1a;">
  <div style="text-align:center;padding:24px 0 16px;">
    <span style="font-family:monospace;font-weight:700;font-size:14px;letter-spacing:0.1em;text-transform:uppercase;">KaliGEO</span>
  </div>
  ${content}
  <hr style="border:none;border-top:1px solid #e5e7eb;margin:32px 0;">
  <p style="color:#9ca3af;font-size:11px;text-align:center;">
    KaliGEO · AI Search Visibility<br>
    <a href="${unsub}" style="color:#9ca3af;text-decoration:underline;">Отписаться от рассылки</a>
  </p>
</body></html>`
}

// ── Email templates ───────────────────────────────────────────────────────────

function emailTemplate1({
  companyName, previewScore, previewUrl, auditUrl, unsub, platformScores,
}: {
  companyName: string
  previewScore: number
  previewUrl: string
  auditUrl: string
  unsub: string
  platformScores: Record<string, { score: number; mentionCount: number; totalQueries: number }>
}) {
  const color = previewScore >= 60 ? "#22c55e" : previewScore >= 30 ? "#f59e0b" : "#ef4444"
  const verdict =
    previewScore < 20  ? "Низкий индекс в экспресс-выборке"
    : previewScore < 30 ? "Низкий индекс в экспресс-выборке"
    : previewScore < 60 ? "Промежуточный индекс в экспресс-выборке"
    : "Повышенный индекс в экспресс-выборке"

  const platformRows = Object.entries(platformScores).map(([name, s]) => {
    const pct = s.totalQueries > 0 ? Math.round((s.mentionCount / s.totalQueries) * 100) : 0
    const barColor = pct >= 50 ? "#22c55e" : pct >= 20 ? "#f59e0b" : "#ef4444"
    return `<tr>
      <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;font-size:13px;color:#374151">${name}</td>
      <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;text-align:right;font-size:13px;font-weight:600;color:${barColor}">${s.score}/100</td>
      <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;text-align:right;font-size:12px;color:#9ca3af">${pct}% запросов</td>
    </tr>`
  }).join("")

  const platformTable = Object.keys(platformScores).length > 0
    ? `<table style="width:100%;border-collapse:collapse;margin:16px 0">
        <tr>
          <th style="text-align:left;font-size:11px;color:#9ca3af;text-transform:uppercase;letter-spacing:.07em;padding:0 0 8px">Платформа</th>
          <th style="text-align:right;font-size:11px;color:#9ca3af;text-transform:uppercase;letter-spacing:.07em;padding:0 0 8px">Score</th>
          <th style="text-align:right;font-size:11px;color:#9ca3af;text-transform:uppercase;letter-spacing:.07em;padding:0 0 8px">Упоминания</th>
        </tr>
        ${platformRows}
      </table>`
    : ""

  return emailWrapper(`
  <div style="background:#f9fafb;border-radius:12px;padding:24px;margin:0 0 20px;text-align:center;">
    <p style="margin:0 0 6px;color:#6b7280;font-size:12px;text-transform:uppercase;letter-spacing:0.08em;font-family:monospace">Индекс AI-видимости</p>
    <div style="font-size:64px;font-weight:700;color:${color};line-height:1;">${previewScore}</div>
    <div style="font-size:18px;color:#9ca3af;">/100</div>
    <p style="margin:10px 0 0;font-size:14px;color:#374151;font-weight:500;">${verdict}</p>
  </div>

  <p style="font-size:15px;color:#374151;line-height:1.7;margin:0 0 16px">
    Мы проверили <strong>${companyName}</strong> в AI-поисковиках.
    Ниже — результаты платформ, которые ответили на наши вопросы:
  </p>

  ${platformTable}

  <div style="text-align:center;margin:24px 0;">
    <a href="${previewUrl}" style="display:inline-block;background:#0f172a;color:white;padding:13px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">
      Посмотреть результаты проверки →
    </a>
    <p style="margin:12px 0 0;font-size:12px;color:#9ca3af">
      <a href="${previewUrl}" style="color:#9ca3af;text-decoration:underline;">Вопросы и результаты по платформам</a>
    </p>
  </div>

  <p style="font-size:13px;color:#9ca3af;text-align:center;margin:0 0 16px">
    Завтра пришлём: три направления проверки AI-видимости
  </p>

  <div style="text-align:center;">
    <a href="${auditUrl}" style="font-size:13px;color:#6b7280;text-decoration:underline;">
      Сразу к тарифам →
    </a>
  </div>`, unsub)
}

function emailTemplate2({
  companyName, niche, auditUrl, unsub,
}: {
  companyName: string
  niche: string
  auditUrl: string
  unsub: string
}) {
  return emailWrapper(`
  <h2 style="font-size:20px;font-weight:700;margin:0 0 16px;">${companyName}: три направления проверки AI-видимости</h2>

  <p style="color:#374151;line-height:1.6;">API-режимы и пользовательские приложения могут отвечать по-разному. Ниже — направления проверки, а не установленные причины отсутствия бренда в вашем замере.</p>

  <div style="background:#fef9f0;border-left:3px solid #f59e0b;padding:12px 16px;margin:20px 0;">
    <p style="margin:0;font-weight:600;font-size:14px;">1. Проверить структурированные данные</p>
    <p style="margin:8px 0 0;font-size:13px;color:#6b7280;">Проверьте факты и соответствие разметки содержимому страницы. Отсутствие Schema.org само по себе не объясняет отсутствие бренда в ответах.</p>
  </div>

  <div style="background:#fef9f0;border-left:3px solid #f59e0b;padding:12px 16px;margin:20px 0;">
    <p style="margin:0;font-weight:600;font-size:14px;">2. Изучить наблюдаемые источники</p>
    <p style="margin:8px 0 0;font-size:13px;color:#6b7280;">Проверьте сохранённые ссылки и native citations. URL в тексте и совместное появление с брендом не доказывают использование страницы как источника.</p>
  </div>

  <div style="background:#fef9f0;border-left:3px solid #f59e0b;padding:12px 16px;margin:20px 0;">
    <p style="margin:0;font-weight:600;font-size:14px;">3. Сопоставить вопросы и страницы</p>
    <p style="margin:8px 0 0;font-size:13px;color:#6b7280;">Выберите релевантные вопросы ниши «${niche.substring(0, 40)}» и страницы с проверяемыми ответами. Полезный контент не гарантирует цитирование.</p>
  </div>

  <p style="font-size:14px;color:#374151;">Полный аудит покажет, каких именно элементов не хватает <strong>${companyName}</strong> и как их добавить.</p>

  <div style="text-align:center;margin:24px 0;">
    <a href="${auditUrl}" style="display:inline-block;background:#0f172a;color:white;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">
      Получить полный аудит →
    </a>
  </div>`, unsub)
}

function emailTemplate3({
  companyName, niche, previewScore, auditUrl, unsub, suggestedCompetitors,
}: {
  companyName: string
  niche: string
  previewScore: number
  auditUrl: string
  unsub: string
  suggestedCompetitors: string[]
}) {
  const competitorList = suggestedCompetitors.slice(0, 3)
  const compSection = competitorList.length > 0
    ? `<div style="background:#fef2f2;border-radius:10px;padding:16px;margin:16px 0">
        <p style="margin:0 0 10px;font-size:13px;font-weight:600;color:#dc2626">Предположенные альтернативы для проверки — не измеренный рейтинг:</p>
        ${competitorList.map((c) => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(220,38,38,.1)">
          <span style="font-size:13px;color:#374151;font-weight:500">${c}</span>
          <span style="margin-left:auto;font-size:11px;color:#dc2626;font-weight:600">конкурент</span>
        </div>`).join("")}
      </div>`
    : `<div style="background:#f9fafb;border-radius:8px;padding:16px;margin:16px 0">
        <p style="margin:0;font-size:13px;color:#6b7280">Для ниши «${niche.substring(0,60)}» бенчмарк не подтверждён. Для сравнения нужен утверждённый состав участников и сопоставимая панель.</p>
      </div>`

  return emailWrapper(`
  <h2 style="font-size:20px;font-weight:700;margin:0 0 12px;color:#111827">${companyName}: как проверить результаты выборки</h2>

  <div style="display:flex;justify-content:space-between;gap:12px;margin:16px 0">
    <div style="text-align:center;flex:1;background:#fef2f2;border:1px solid #fecaca;padding:16px;border-radius:10px">
      <div style="font-size:36px;font-weight:700;color:#ef4444;line-height:1">${previewScore}</div>
      <div style="font-size:11px;color:#9ca3af;margin-top:4px">Ваш score</div>
    </div>
    <div style="text-align:center;flex:1;background:#f0fdf4;border:1px solid #86efac;padding:16px;border-radius:10px">
      <div style="font-size:36px;font-weight:700;color:#22c55e;line-height:1">N/A</div>
      <div style="font-size:11px;color:#9ca3af;margin-top:4px">Нишевой бенчмарк не измерен</div>
    </div>
  </div>

  ${compSection}

  <p style="font-size:14px;color:#374151;line-height:1.7;margin:16px 0">
    По одному замеру нельзя установить динамику или преимущество конкурентов. Повторите сопоставимую панель с теми же условиями.
  </p>

  <div style="text-align:center;margin:24px 0;">
    <a href="${auditUrl}" style="display:inline-block;background:#0f172a;color:white;padding:13px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">
      Проверить полную панель →
    </a>
  </div>`, unsub)
}

function emailTemplate4({
  companyName, previewScore, auditUrl, unsub,
}: {
  companyName: string
  previewScore: number
  auditUrl: string
  unsub: string
}) {
  return emailWrapper(`
  <h2 style="font-size:20px;font-weight:700;margin:0 0 4px;">Последнее письмо про ${companyName}</h2>
  <p style="color:#9ca3af;font-size:13px;margin:0 0 20px;">Результаты быстрой проверки сохранены</p>

  <div style="background:#fef2f2;border-radius:8px;padding:20px;margin:16px 0;text-align:center;">
    <p style="margin:0;font-size:14px;color:#dc2626;font-weight:600;">Ваш скан доступен по ссылке из первого письма</p>
    <p style="margin:8px 0 0;font-size:13px;color:#6b7280;">AI Score ${previewScore}/100 — результат быстрой проверки</p>
  </div>

  <p style="font-size:14px;color:#374151;line-height:1.6;">
    Полный аудит показывает результаты утверждённой панели и адресные проверки при наличии доказательств. При недостатке данных вывод обозначается N/A.
  </p>

  <div style="text-align:center;margin:24px 0;">
    <a href="${auditUrl}" style="display:inline-block;background:#dc2626;color:white;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:700;font-size:16px;">
      Запустить аудит сейчас →
    </a>
  </div>

  <p style="font-size:12px;color:#9ca3af;text-align:center;">
    Если вас не интересует AI-видимость прямо сейчас — просто проигнорируйте это письмо.
  </p>`, unsub)
}

function emailTemplate5({
  companyName, niche, landingUrl, auditUrl, unsub,
}: {
  companyName: string
  niche: string
  landingUrl: string
  auditUrl: string
  unsub: string
}) {
  return emailWrapper(`
  <p style="margin:0 0 6px;font-size:11px;color:#9ca3af;text-transform:uppercase;letter-spacing:.1em;font-family:monospace">День 14 · Обновление</p>
  <h2 style="font-size:20px;font-weight:700;margin:0 0 16px;color:#111827">${companyName}: что происходит с AI-видимостью в вашей нише</h2>

  <p style="font-size:15px;color:#374151;line-height:1.7;margin:0 0 16px">
    Прошло две недели с момента проверки ниши <em>"${niche.substring(0, 60)}"</em>. Без нового сопоставимого замера направление изменений неизвестно.
  </p>

  <div style="background:#f9fafb;border-radius:12px;padding:20px;margin:0 0 20px">
    <p style="margin:0 0 12px;font-size:13px;font-weight:600;color:#111827">Что можно проверить перед повторным замером</p>
    ${[
      ["Wikipedia и Wikidata", "Проверяйте присутствие в источниках, действительно наблюдаемых в вашем режиме; универсальная доля данных неизвестна."],
      ["Schema.org разметка", "Сопоставьте разметку с фактами на странице; наличие разметки не гарантирует упоминание."],
      ["Ответы на релевантные вопросы", "Проверьте ясность и подтверждённость ответов. Универсального лимита длины для цитирования нет."],
    ].map(([t, d]) => `<div style="padding:8px 0;border-bottom:1px solid #e5e7eb">
      <p style="margin:0 0 2px;font-size:13px;font-weight:600;color:#111827">→ ${t}</p>
      <p style="margin:0;font-size:12px;color:#6b7280">${d}</p>
    </div>`).join("")}
  </div>

  <p style="font-size:14px;color:#374151;line-height:1.7;margin:0 0 20px">
    Для более глубокой проверки согласуйте полный набор вопросов и условия измерения. Результат относится к этой панели, а не ко всему рынку.
  </p>

  <div style="text-align:center;margin:0">
    <a href="${auditUrl}" style="display:inline-block;background:#0f172a;color:white;padding:13px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">
      Запустить полный аудит →
    </a>
  </div>

  <p style="font-size:12px;color:#9ca3af;text-align:center;margin:16px 0 0">
    Это последнее письмо в этой серии. Если передумаете — всегда рады видеть вас на <a href="${landingUrl}" style="color:#9ca3af;text-decoration:underline;">${new URL(landingUrl).hostname}</a>
  </p>`, unsub)
}
