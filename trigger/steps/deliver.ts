import {escapeHtml} from "../../lib/report/download-utils"
import {getMarketConfig,type Market} from "../../lib/market"
import { Resend } from "resend"

// Lazy init — env vars are loaded at runtime, not at import time
function getResend() {
  return new Resend(process.env.RESEND_API_KEY ?? "re_placeholder")
}

export interface DeliveryOptions {
  deliveryKey?: string
  to: string
  market: Market
  companyName: string
  overallScore: number
  reportUrl: string
  pdfUrl?: string
  hasActionPlan?: boolean  // true for STANDARD/ADVANCED — меняет subject
  quickWins?: string[]     // top-3 шага из action plan для тела письма
}

export interface FollowUpDeliveryOptions {
  deliveryKey?: string
  to: string
  market: Market
  companyName: string
  overallScore: number
  baselineScore: number | null
  measuredDelta?: number | null
  reportUrl: string
  pdfUrl?: string
}

export async function sendFollowUpEmail(opts: FollowUpDeliveryOptions): Promise<void> {
  const { to, companyName, overallScore, baselineScore, reportUrl, pdfUrl } = opts
  const delta = baselineScore === null ? null : opts.measuredDelta === undefined ? overallScore - baselineScore : opts.measuredDelta
  const deltaStr = delta === null ? "—" : (delta>0?"+":"")+String(delta).replace(".",",")
  const deltaColor = delta === null ? "#666" : delta > 0 ? "#16a34a" : delta < 0 ? "#dc2626" : "#666"


  const sent=await getResend().emails.send({
    from: getMarketConfig(opts.market).fromEmail,
    to,
    subject: `Ежемесячный AI-аудит готов — ${companyName} · упоминания ${overallScore}%`,
    html: `
<!DOCTYPE html>
<html>
<body style="font-family: -apple-system, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #1a1a1a;">
  <div style="text-align: center; padding: 32px 0;">
    <h1 style="font-size: 28px; font-weight: 700; margin: 0;">KaliGEO</h1>
    <p style="color: #666; margin: 8px 0 0;">Ежемесячный мониторинг AI-видимости</p>
  </div>

  <div style="background: #f9fafb; border-radius: 12px; padding: 32px; margin: 24px 0; text-align: center;">
    <p style="margin: 0 0 16px; color: #666; font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em;">Доля ответов с упоминанием, %</p>
    <div style="display: flex; justify-content: center; align-items: center; gap: 24px;">
      <div>
        <p style="margin: 0 0 4px; color: #999; font-size: 12px;">БЫЛО</p>
        <div style="font-size: 48px; font-weight: 700; color: #999; line-height: 1;">${baselineScore ?? "N/A"}</div>
      </div>
      <div style="font-size: 28px; font-weight: 700; color: ${deltaColor};">${deltaStr}</div>
      <div>
        <p style="margin: 0 0 4px; color: #666; font-size: 12px;">СТАЛО</p>
        <div style="font-size: 48px; font-weight: 700; color: #0f172a; line-height: 1;">${overallScore} </div>
      </div>
    </div>
    <p style="margin: 16px 0 0; color: #666; font-size: 14px;">для компании <strong>${escapeHtml(companyName)}</strong></p>
  </div>

  <p>${delta === null ? "Динамика N/A. Для сравнения нужны два независимых полных замера с одинаковыми вопросами и версиями моделей. Текущий результат доступен отдельно." : `Частота упоминаний на тех же вопросах изменилась на ${deltaStr} п.п. Это наблюдение, а не доказательство причины или устойчивого изменения.`}</p>
  <p>В отчёте доступны исходные вопросы, ответы и условия измерения. Сравнение отображается только при сопоставимых данных.</p>

  <div style="text-align: center; margin: 32px 0;">
    <a href="${reportUrl}" style="display: inline-block; background: #0f172a; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 16px;">
      Открыть отчёт →
    </a>
  </div>

  ${pdfUrl ? `<p style="text-align: center; margin: 8px 0;">
    <a href="${pdfUrl}" style="color: #666; font-size: 14px;">Скачать PDF-версию</a>
  </p>` : ""}

  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 32px 0;">

  <p style="color: #666; font-size: 12px; text-align: center;">
    KaliGEO · AI Search Visibility Audit<br>
    Если у вас есть вопросы, ответьте на это письмо
  </p>
</body>
</html>`,
  },opts.deliveryKey?{idempotencyKey:opts.deliveryKey}:undefined)
  if(sent.error) throw Error("Почтовый сервис отклонил отправку повторного аудита")
}

export async function sendReportEmail(opts: DeliveryOptions): Promise<void> {
  const { to, companyName, overallScore, reportUrl, pdfUrl, hasActionPlan, quickWins } = opts


  const subject = hasActionPlan
    ? `Ваш аудит и план по улучшению видимости готовы — ${companyName} · упоминания ${overallScore}%`
    : `Ваш AI-аудит готов — ${companyName} · упоминания ${overallScore}%`

  const quickWinsBlock = hasActionPlan && quickWins && quickWins.length > 0
    ? `<p style="margin: 24px 0 8px; font-weight: 600; color: #0f172a;">Адресные пункты для проверки:</p>
       <ol style="line-height: 1.9; color: #444; padding-left: 20px;">
         ${quickWins.slice(0, 3).map((w) => `<li>${w}</li>`).join("")}
       </ol>`
    : ""

  const sent=await getResend().emails.send({
    from: getMarketConfig(opts.market).fromEmail,
    to,
    subject,
    html: `
<!DOCTYPE html>
<html>
<body style="font-family: -apple-system, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #1a1a1a;">
  <div style="text-align: center; padding: 32px 0;">
    <h1 style="font-size: 28px; font-weight: 700; margin: 0;">KaliGEO</h1>
    <p style="color: #666; margin: 8px 0 0;">AI Search Visibility Audit</p>
  </div>

  <div style="background: #f9fafb; border-radius: 12px; padding: 32px; margin: 24px 0; text-align: center;">
    <p style="margin: 0 0 8px; color: #666; font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em;">Доля ответов с упоминанием без подсказки бренда</p>
    <div style="font-size: 72px; font-weight: 700; color: #0f172a; line-height: 1;">${overallScore}%</div>

    <p style="margin: 16px 0 0; color: #666; font-size: 14px;">для компании <strong>${escapeHtml(companyName)}</strong></p>
  </div>

  <p>Ваш ${hasActionPlan ? "аудит и план по улучшению AI-видимости" : "аудит AI-видимости"} готов. В отчёте вы найдёте:</p>
  <ul style="line-height: 1.8; color: #444;">
    <li>Частоту упоминаний по каждой платформе</li>
    <li>Примеры ответов и подтверждённые альтернативы, если они встретились</li>
    <li>Приоритетный вопрос и способ проверки результата</li>
    ${hasActionPlan ? "<li>План работы на 30, 60 и 90 дней</li>" : ""}
  </ul>

  ${quickWinsBlock}

  <div style="text-align: center; margin: 32px 0;">
    <a href="${reportUrl}" style="display: inline-block; background: #0f172a; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 16px;">
      Открыть интерактивный отчёт →
    </a>
  </div>

  ${pdfUrl ? `<p style="text-align: center; margin: 8px 0;">
    <a href="${pdfUrl}" style="color: #666; font-size: 14px;">Скачать PDF-версию</a>
  </p>` : ""}

  <p style="text-align: center; margin: 16px 0 0;">
    <a href="${new URL(reportUrl).origin}/my/dashboard" style="color: #999; font-size: 13px;">
      Все ваши аудиты → Личный кабинет
    </a>
  </p>

  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 32px 0;">

  <p style="color: #666; font-size: 12px; text-align: center;">
    KaliGEO · AI Search Visibility Audit<br>
    Если у вас есть вопросы, ответьте на это письмо
  </p>
</body>
</html>`,
  },opts.deliveryKey?{idempotencyKey:opts.deliveryKey}:undefined)
  if(sent.error) throw Error("Почтовый сервис отклонил письмо")
}
