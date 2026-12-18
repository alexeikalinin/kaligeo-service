import { canonicalReportMetrics } from "../lib/report/geo-payload"
import { sameMeasurementScope } from "../lib/analysis/measurement-series"
import { measurementOrigin } from "../lib/analysis/measurement-compatibility"
import { schedules } from "@trigger.dev/sdk/v3"
import { Resend } from "resend"
import { prisma } from "../lib/prisma"
import { getMarketConfig, type Market } from "../lib/market"

function getResend() {
  return new Resend(process.env.RESEND_API_KEY ?? "re_placeholder")
}

const MONITOR_TIERS = new Set(["MONITOR_START", "MONITOR_PRO", "MONITOR_AGENT"])

// GEO-совет месяца — ротируется по индексу месяца
const MONTHLY_GEO_TIPS = [
  {
    title: "Проверьте доступность ключевых страниц",
    body: "Проверьте HTTP-ответы, robots.txt и noindex для нужных поисковых роботов. Разрешения поискового обхода и обучения моделей различаются. Блокировка отдельного робота не доказывает нулевую AI-видимость.",
    effort: "30 минут",
  },
  {
    title: "Сверьте факты о компании",
    body: "Проверьте названия, контакты, регионы обслуживания и актуальные условия на сайте и внешних карточках. Исправления затем проверяйте повторным аудитом на той же панели вопросов.",
    effort: "1 час",
  },
  {
    title: "Улучшите ответы на вопросы клиентов",
    body: "Выберите тему из аудита, добавьте проверяемый ответ на подходящую страницу и сохраните дату изменения. Наличие FAQ, schema или llms.txt само по себе не гарантирует цитирование.",
    effort: "2–3 часа",
  },
]

export const monitorDigest = schedules.task({
  id: "monitor-digest",
  // 1-го числа каждого месяца в 8:00 UTC
  cron: "0 8 1 * *",

  run: async () => {
    const now = new Date()
    const monthIdx = now.getMonth() // 0-11
    const monthName = now.toLocaleDateString("ru-RU", { month: "long", year: "numeric" })
    const geoTip = MONTHLY_GEO_TIPS[monthIdx % MONTHLY_GEO_TIPS.length]

    // 30 дней назад
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

    // Найти всех активных MONITOR-клиентов
    const activeJobs = await prisma.auditJob.findMany({
      where: {
        subscriptionActiveUntil: { gt: now },
        OR:[{source:null},{source:{not:"qa-acceptance"}}],
        status: "COMPLETED",
        emailOptOut: false,
      },
      include: { queryResults: { select: { id:true,platform:true,query:true,response:true } } },
      orderBy: { completedAt: "desc" },
    })

    // Дедупликация по email
    const byEmail = new Map<string, typeof activeJobs[number]>()
    for (const job of activeJobs) {
      if (!MONITOR_TIERS.has(job.subscriptionTier ?? "")) continue
      const scope=JSON.stringify([job.clientId,job.clientEmail,job.market,job.websiteUrl])
      if (!byEmail.has(scope)) {
        byEmail.set(scope, job)
      }
    }

    console.log(`[monitor-digest] Sending to ${byEmail.size} active MONITOR clients`)

    let sent = 0
    for (const latestJob of byEmail.values()) {
      const email=latestJob.clientEmail
      try {
        // Текущий отчёт
        const latestReport = await prisma.report.findUnique({
          where: { jobId: latestJob.id },
          select: { overallScore: true, visibilityScores: true },
        })
        if (!latestReport) continue

        // Отчёт ~30 дней назад
        const prevJob = await prisma.auditJob.findFirst({
          where: {
            clientEmail: email,
            clientId:latestJob.clientId,
            market: latestJob.market,
            websiteUrl: latestJob.websiteUrl,
            OR: [{ source: null }, { source: { not: "qa-acceptance" } }],
            status: "COMPLETED",
            completedAt: { lte: thirtyDaysAgo },
          },
          include: { report: { select: { overallScore: true, visibilityScores: true } },queryResults:{select:{id:true,platform:true,query:true,response:true}} },
          orderBy: { completedAt: "desc" },
        })

        const current=canonicalReportMetrics({...latestJob,report:latestReport})
        const previous=prevJob?canonicalReportMetrics(prevJob):null
        const currentScore = current.projection?.overallScore??null
        const comparable = currentScore!==null && !!previous?.projection && !!prevJob && !!prevJob.completedAt && sameMeasurementScope(latestJob, prevJob)
          // A copied report's completion date is not a new observation time.
          // With only two loaded audits, even distinct direct origin IDs can
          // conceal a multi-hop copy of the same original measurement.
          && latestJob.id !== prevJob.id
          && measurementOrigin(latestJob.id, latestJob.analysisSnapshot) === latestJob.id
          && measurementOrigin(prevJob.id, prevJob.analysisSnapshot) === prevJob.id
        const prevScore = comparable ? previous!.projection!.overallScore : null
        const scoreDelta = prevScore !== null && currentScore!==null ? currentScore - prevScore : null

        // Only the canonical complete discovery panel can supply current scores or dynamics.
        const platforms = current.projection?Object.entries(current.projection.visibilityScores).map(([platform, s]) => {
          const prev = comparable ? previous!.projection!.visibilityScores[platform]?.score??null : null
          const delta = prev !== null ? s.score - prev : null
          return { platform, score: s.score, delta }
        }).sort((a,b)=>Math.abs(b.delta??0)-Math.abs(a.delta??0)):[]

        const bestPlatforms = platforms.filter((p) => (p.delta ?? 0) > 0).slice(0, 2)
        const warnPlatforms = platforms.filter((p) => (p.delta ?? 0) < -5 || p.score < 25).slice(0, 2)

        const { appUrl, fromEmail } = getMarketConfig((latestJob.market as Market) ?? "ru")
        const reportUrl = `${appUrl}/report/${latestJob.id}?token=${latestJob.reportToken}`
        const dashboardUrl = `${appUrl}/my/dashboard`
        const unsub = `${appUrl}/api/audit/unsubscribe?jobId=${latestJob.id}`

        const delivery=await getResend().emails.send({
          from: fromEmail,
          to: email,
          subject: `${latestJob.companyName}: AI-видимость за ${monthName} — дайджест`,
          html: buildDigestEmail({
            measuredAt:(latestJob.completedAt??latestJob.createdAt).toISOString(),
            previousMeasuredAt:comparable?prevJob!.completedAt!.toISOString():null,
            measurementNotes:current.notes,
            companyName: latestJob.companyName,
            monthName,
            currentScore,
            prevScore,
            scoreDelta,
            bestPlatforms,
            warnPlatforms,
            geoTip,
            reportUrl,
            dashboardUrl,
            unsub,
          }),
        })

        if(delivery.error)throw Error("Digest delivery rejected")
        sent++
      } catch (err) {
        console.error(`[monitor-digest] Failed for ${email}:`, err)
      }
    }

    console.log(`[monitor-digest] Done. Sent: ${sent}/${byEmail.size}`)
    return { total: byEmail.size, sent }
  },
})

function buildDigestEmail({
  companyName, measuredAt, previousMeasuredAt, measurementNotes, monthName, currentScore, prevScore, scoreDelta,
  bestPlatforms, warnPlatforms, geoTip, reportUrl, dashboardUrl, unsub,
}: {
  companyName: string
  measuredAt: string
  previousMeasuredAt:string|null
  measurementNotes:string[]
  monthName: string
  currentScore: number|null
  prevScore: number | null
  scoreDelta: number | null
  bestPlatforms: { platform: string; score: number; delta: number | null }[]
  warnPlatforms: { platform: string; score: number; delta: number | null }[]
  geoTip: { title: string; body: string; effort: string }
  reportUrl: string
  dashboardUrl: string
  unsub: string
}) {
  const scoreColor = currentScore===null?"#6b7280":currentScore >= 60 ? "#22c55e" : currentScore >= 30 ? "#f59e0b" : "#ef4444"
  const deltaColor = (scoreDelta ?? 0) > 0 ? "#16a34a" : (scoreDelta ?? 0) < 0 ? "#dc2626" : "#6b7280"
  const deltaStr = scoreDelta !== null
    ? (scoreDelta > 0 ? `↑ +${scoreDelta}` : scoreDelta < 0 ? `↓ ${scoreDelta}` : "→ 0")
    : "—"

  const platformRows = (items: typeof bestPlatforms, isWarn: boolean) =>
    items.map((p) => `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f3f4f6">
        <span style="font-size:14px;font-weight:500;color:#111827">${p.platform}</span>
        <div style="display:flex;align-items:center;gap:10px">
          <span style="font-size:14px;font-weight:700;color:${isWarn ? "#dc2626" : "#22c55e"}">${p.score}</span>
          ${p.delta !== null ? `<span style="font-size:12px;color:${p.delta > 0 ? "#16a34a" : "#dc2626"};font-family:monospace">${p.delta > 0 ? `+${p.delta}` : p.delta}</span>` : ""}
        </div>
      </div>`).join("")

  return `<!DOCTYPE html><html lang="ru">
<head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f9fafb;margin:0;padding:0;color:#111827">
<div style="max-width:580px;margin:0 auto;padding:32px 20px">
  <div style="text-align:center;margin-bottom:28px">
    <span style="font-family:monospace;font-weight:700;font-size:13px;letter-spacing:.12em;text-transform:uppercase">KaliGEO</span>
  </div>
  <div style="background:#fff;border-radius:16px;padding:32px;border:1px solid #e5e7eb">

    <p style="margin:0 0 6px;font-size:11px;color:#9ca3af;text-transform:uppercase;letter-spacing:.1em;font-family:monospace">Ежемесячный дайджест · ${monthName}</p>
    <h1 style="margin:0 0 20px;font-size:22px;font-weight:700;color:#111827">${companyName}: последний GEO-замер</h1>

    <p style="font-size:12px;color:#6b7280">Дата последнего завершённого аудита: ${new Date(measuredAt).toLocaleDateString("ru-RU",{timeZone:"Europe/Minsk"})}. Это не новый замер в момент отправки письма.</p>
    <!-- Score block -->
    <div style="background:#f9fafb;border-radius:12px;padding:20px;margin:0 0 24px;text-align:center">
      <div style="display:inline-flex;align-items:baseline;gap:8px">
        <span style="font-size:64px;font-weight:700;color:${scoreColor};line-height:1">${currentScore??"N/A"}</span>
        ${currentScore!==null?'<span style="font-size:20px;color:#9ca3af">%</span>':""}
      </div>
      ${scoreDelta !== null ? `
      <div style="margin-top:8px">
        <span style="font-size:18px;font-weight:600;color:${deltaColor}">${deltaStr}</span>
        <span style="font-size:13px;color:#9ca3af;margin-left:6px">между сопоставимыми аудитами</span>
      </div>` : ""}
      ${prevScore !== null ? `<p style="margin:6px 0 0;font-size:12px;color:#9ca3af">Был: ${prevScore} → Стал: ${currentScore}</p>` : ""}
    </div>

    ${previousMeasuredAt?`<p style="font-size:12px;color:#6b7280">Предыдущий аудит: ${new Date(previousMeasuredAt).toLocaleDateString("ru-RU",{timeZone:"Europe/Minsk"})}.</p>`:""}
    <p style="font-size:13px;color:#6b7280">Показатель — частота упоминаний в полной discovery-панели. Это не доля цитирований. N/A означает, что актуальный показатель не установлен.</p>
    ${measurementNotes.map(note=>`<p style="font-size:11px;color:#6b7280">${note.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}</p>`).join("")}

    <!-- Best platforms -->
    ${bestPlatforms.length > 0 ? `
    <div style="margin:0 0 20px">
      <p style="font-size:12px;color:#9ca3af;text-transform:uppercase;letter-spacing:.08em;font-family:monospace;margin:0 0 10px">Лучшая динамика</p>
      ${platformRows(bestPlatforms, false)}
    </div>` : ""}

    <!-- Warn platforms -->
    ${warnPlatforms.length > 0 ? `
    <div style="margin:0 0 20px">
      <p style="font-size:12px;color:#9ca3af;text-transform:uppercase;letter-spacing:.08em;font-family:monospace;margin:0 0 10px">Требуют внимания</p>
      ${platformRows(warnPlatforms, true)}
    </div>` : ""}

    <!-- Monthly GEO tip -->
    <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:12px;padding:18px;margin:0 0 24px">
      <p style="margin:0 0 4px;font-size:11px;color:#15803d;text-transform:uppercase;letter-spacing:.08em;font-family:monospace">Совет месяца</p>
      <p style="margin:0 0 8px;font-size:15px;font-weight:700;color:#111827">${geoTip.title}</p>
      <p style="margin:0 0 10px;font-size:13px;color:#374151;line-height:1.6">${geoTip.body}</p>
      <span style="font-size:12px;background:#fff;border:1px solid #d1fae5;padding:3px 8px;border-radius:6px;color:#6b7280">⏱ ${geoTip.effort}</span>
    </div>

    <!-- CTAs -->
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <a href="${reportUrl}" style="display:block;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:12px;text-align:center;text-decoration:none;font-size:13px;font-weight:600;color:#374151">
        Открыть отчёт
      </a>
      <a href="${dashboardUrl}" style="display:block;background:#111827;border-radius:8px;padding:12px;text-align:center;text-decoration:none;font-size:13px;font-weight:600;color:#fff">
        Личный кабинет →
      </a>
    </div>

  </div>
  <p style="text-align:center;margin-top:16px;font-size:11px;color:#9ca3af">
    KaliGEO · AI Search Visibility · <a href="${unsub}" style="color:#9ca3af">Отписаться</a>
  </p>
</div>
</body></html>`
}
