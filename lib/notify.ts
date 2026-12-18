import { jobLabel } from "./job-label"
const escapeTg = (s:string) => s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
import {getMarketConfig,type Market} from "./market"
import { Resend } from "resend"

function getResend() {
  return new Resend(process.env.RESEND_API_KEY ?? "re_placeholder")
}

export async function notifyProviderReserve(risks:string[]){
 await sendTelegram("KaliGEO · Проверьте остатки и доступ к ИИ\n"+risks.map(escapeTg).join("\n")+"\nКабинет владельца → Расходы ИИ",true)
}

async function sendTelegram(text: string, strict=false): Promise<void> {
  const token = process.env.ADMIN_TELEGRAM_BOT_TOKEN
  const chatId = process.env.ADMIN_TELEGRAM_CHAT_ID
  if (!token || !chatId) { if(strict)throw Error("Не настроен Telegram владельца"); return }
  try {
    const response=await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", link_preview_options: { is_disabled: true } }),
    })
    if(strict&&(!response.ok||!(await response.json()).ok))throw Error()
  } catch {
    if(strict)throw Error("Не доставлено уведомление об остатках ИИ")
    // non-fatal
  }
}

async function sendAdminEmail(subject: string, html: string, market:Market): Promise<void> {
  const adminEmail = process.env.ADMIN_EMAIL
  if (!adminEmail || !process.env.RESEND_API_KEY) return
  try {
    await getResend().emails.send({
      from: getMarketConfig(market).fromEmail,
      to: adminEmail,
      subject,
      html,
    })
  } catch {
    // non-fatal
  }
}

function row(label: string, value: string) {
  return `<tr><td style="color:#888;padding:4px 12px 4px 0;white-space:nowrap">${label}</td><td style="color:#eee">${value}</td></tr>`
}

function adminBase(body: string) {
  return `<div style="font-family:monospace;background:#0f172a;color:#e2e8f0;padding:24px;border-radius:8px;max-width:560px">${body}</div>`
}

// ── New audit request (PENDING_PAYMENT) ──────────────────────────────────────

export async function notifyNewAuditRequest(opts: {
  companyName: string
  clientEmail: string
  websiteUrl: string
  tier: string
  clientNumber: number | null
  market: Market
  jobId: string
  createdAt?: Date
}) {
  const { companyName, clientEmail, websiteUrl, tier, clientNumber, jobId } = opts
  const clientTag = clientNumber ? `KG-${String(clientNumber).padStart(3, "0")}` : "новый"
  const adminUrl = `${getMarketConfig(opts.market).appUrl}/admin/jobs/${jobId}`

  const tg = [
    `📥 <b>Новая заявка</b>`,
    jobLabel(jobId,opts.createdAt),
    `Контур: ${new URL(getMarketConfig(opts.market).landingUrl).hostname}`,
    `Компания · ${escapeTg(companyName)}`,
    `Тариф: ${tier}`,
    `Сайт · ${escapeTg(websiteUrl)}`,
    `👉 Открыть заявку: ${adminUrl}`,
  ].join("\n")
  await sendTelegram(tg)

  const html = adminBase(`
    <h2 style="margin:0 0 16px;font-size:18px">📥 Новая заявка на аудит</h2>
    <table style="border-collapse:collapse">
      ${row("Клиент", `${clientTag} · ${companyName}`)}
      ${row("Email", clientEmail)}
      ${row("Сайт", websiteUrl)}
      ${row("Тариф", tier)}
      ${row("Job ID", jobId)}
    </table>
    <div style="margin-top:20px">
      <a href="${adminUrl}" style="background:#facc15;color:#000;padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:bold">
        Открыть заявку →
      </a>
    </div>
  `)
  await sendAdminEmail(`📥 Новая заявка: ${companyName} [${tier}]`, html, opts.market)
}

// ── Audit started (payment confirmed) ────────────────────────────────────────

export async function notifyAuditStarted(opts: {
  companyName: string
  tier: string
  jobId: string
  createdAt?: Date
  market: Market
}) {
  const { companyName, tier, jobId } = opts
  const jobUrl = `${getMarketConfig(opts.market).appUrl}/admin/jobs/${jobId}`

  const tg = `💳 <b>Оплата подтверждена</b>\n${jobLabel(jobId,opts.createdAt)}\n${escapeTg(companyName)} · ${tier}\nПодготовка поставлена в очередь. Опрос ИИ начнётся после согласования.\n${jobUrl}`
  await sendTelegram(tg)
}

// ── Audit completed ───────────────────────────────────────────────────────────

export async function notifyAuditCompleted(opts: {
  companyName: string
  clientEmail: string
  tier: string
  overallScore: number
  reportUrl: string
  jobId: string
  createdAt?: Date
  isFollowUp?: boolean
  market: Market
}) {
  const { companyName, clientEmail, tier, overallScore, reportUrl, isFollowUp } = opts
  const emoji = overallScore >= 60 ? "🟢" : overallScore >= 30 ? "🟡" : "🔴"
  const label = isFollowUp ? "Повторный аудит готов" : "Аудит готов"

  const tg = [
    `${emoji} <b>${label}</b>`,
    jobLabel(opts.jobId,opts.createdAt),
    `${escapeTg(companyName)} · ${tier}`,
    `Score: ${overallScore}/100`,
    `${getMarketConfig(opts.market).appUrl}/admin/jobs/${opts.jobId}/report`,
  ].join("\n")
  await sendTelegram(tg)

  const html = adminBase(`
    <h2 style="margin:0 0 16px;font-size:18px">${emoji} ${label}</h2>
    <table style="border-collapse:collapse">
      ${row("Компания", companyName)}
      ${row("Email", clientEmail)}
      ${row("Тариф", tier)}
      ${row("Score", `${overallScore}/100`)}
    </table>
    <div style="margin-top:20px">
      <a href="${reportUrl}" style="background:#22c55e;color:#000;padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:bold">
        Открыть отчёт →
      </a>
    </div>
  `)
  await sendAdminEmail(`${emoji} ${label}: ${companyName} — ${overallScore}/100`, html, opts.market)
}

// ── Magic link ───────────────────────────────────────────────────────────────

export async function sendMagicLinkEmail(opts: {
  to: string
  magicLinkUrl: string
  fromEmail: string
}): Promise<void> {
  const { to, magicLinkUrl, fromEmail } = opts
  await getResend().emails.send({
    from: fromEmail,
    to,
    subject: "Ссылка для входа в KaliGEO",
    html: `
<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:20px;color:#1a1a1a;">
  <div style="text-align:center;padding:24px 0;">
    <h1 style="font-size:24px;font-weight:700;margin:0;letter-spacing:-0.5px;">KaliGEO</h1>
    <p style="color:#666;margin:6px 0 0;font-size:14px;">AI Search Visibility</p>
  </div>
  <div style="background:#f9fafb;border-radius:12px;padding:28px;margin:20px 0;text-align:center;">
    <p style="margin:0 0 20px;color:#444;font-size:15px;">Нажмите кнопку, чтобы войти в личный кабинет.<br>Ссылка действительна 15 минут.</p>
    <a href="${magicLinkUrl}" style="display:inline-block;background:#C8F24A;color:#0F1115;padding:13px 28px;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;">
      Войти в кабинет →
    </a>
  </div>
  <p style="color:#999;font-size:11px;text-align:center;margin:0;">Если вы не запрашивали вход — просто проигнорируйте это письмо.</p>
</body>
</html>`,
  })
}

// ── Audit failed ──────────────────────────────────────────────────────────────

export async function notifyAuditFailed(opts: {
  companyName: string
  tier: string
  jobId: string
  createdAt?: Date
  market: Market
  errorMessage?: string
}) {
  const { companyName, tier, jobId, errorMessage } = opts
  const jobUrl = `${getMarketConfig(opts.market).appUrl}/admin/jobs/${jobId}`

  const tg = [
    `🔴 <b>Аудит остановлен</b>`,
    jobLabel(opts.jobId,opts.createdAt),
    `${escapeTg(companyName)} · ${tier}`,
    errorMessage ? `Ошибка: ${escapeTg(errorMessage.slice(0, 200))}` : "",
    jobUrl,
  ].filter(Boolean).join("\n")
  await sendTelegram(tg)

  const html = adminBase(`
    <h2 style="margin:0 0 16px;font-size:18px">🔴 Аудит упал</h2>
    <table style="border-collapse:collapse">
      ${row("Компания", companyName)}
      ${row("Тариф", tier)}
      ${row("Job ID", jobId)}
      ${errorMessage ? row("Ошибка", `<span style="color:#f87171">${errorMessage.slice(0, 400)}</span>`) : ""}
    </table>
    <div style="margin-top:20px">
      <a href="${jobUrl}" style="background:#ef4444;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:bold">
        Перезапустить →
      </a>
    </div>
  `)
  await sendAdminEmail(`🔴 Аудит упал: ${companyName}`, html, opts.market)
}

// ── Subscription billing (MONITOR_*) ─────────────────────────────────────────

export async function notifySubscriptionCharged(opts: {
  companyName: string
  tier: string
  jobId: string
  market: Market
}) {
  const { companyName, tier, jobId } = opts
  const jobUrl = `${getMarketConfig(opts.market).appUrl}/admin/jobs/${jobId}`
  await sendTelegram(`💳 <b>Автосписание прошло</b>\n${companyName} · ${tier}\n${jobUrl}`)
}

export async function notifySubscriptionPastDue(opts: {
  companyName: string
  email: string
  tier: string
  error: string
  market: Market
}) {
  const { companyName, email, tier, error } = opts
  const tg = [
    `⚠️ <b>Подписка просрочена (3 неудачные попытки)</b>`,
    `${companyName} (${email}) · ${tier}`,
    `Ошибка: ${error.slice(0, 200)}`,
  ].join("\n")
  await sendTelegram(tg)

  const html = adminBase(`
    <h2 style="margin:0 0 16px;font-size:18px">⚠️ Подписка просрочена</h2>
    <table style="border-collapse:collapse">
      ${row("Компания", companyName)}
      ${row("Email", email)}
      ${row("Тариф", tier)}
      ${row("Ошибка", `<span style="color:#f87171">${error.slice(0, 400)}</span>`)}
    </table>
  `)
  await sendAdminEmail(`⚠️ Подписка просрочена: ${companyName}`, html, opts.market)
}

export async function notifySubscriptionCanceled(opts: {
  companyName: string
  email: string
  tier: string
  reason: string
}) {
  const { companyName, email, tier, reason } = opts
  await sendTelegram(`🚫 <b>Подписка отменена</b>\n${companyName} (${email}) · ${tier}\nПричина: ${reason}`)
}

export async function notifyScoreDrop(opts: {
  companyName: string
  email: string
  currentScore: number
  prevScore: number
  delta: number
}) {
  const { companyName, email, currentScore, prevScore, delta } = opts
  const tg = [
    `⚠️ <b>Падение AI-видимости</b>`,
    `${companyName} (${email})`,
    `${prevScore} → ${currentScore} (${delta})`,
  ].join("\n")
  await sendTelegram(tg)
}
