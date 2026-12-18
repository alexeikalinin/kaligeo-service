import { deliverConfirmedAlert } from "../lib/analysis/confirmed-alert-delivery"
import { canonicalReportMetrics } from "../lib/report/geo-payload"
import { confirmedDrop } from "../lib/analysis/measurement-series"
import { schedules } from "@trigger.dev/sdk/v3"
import { getMarketConfig, type Market } from "../lib/market"
import { prisma } from "@/lib/prisma"
import { Resend } from "resend"
import { notifyScoreDrop } from "@/lib/notify"

const ALERT_THRESHOLD = 10 // минимальное падение score для уведомления
const MONITOR_TIERS = new Set(["MONITOR_START", "MONITOR_PRO", "MONITOR_AGENT"])

function getResend() {
  return new Resend(process.env.RESEND_API_KEY ?? "re_placeholder")
}

export const monitoringAlerts = schedules.task({
  id: "monitoring-alerts",
  // Каждую пятницу в 10:00 UTC
  cron: "0 10 * * 5",
  run: async () => {
    console.log("[monitoring-alerts] Starting weekly alert check")

    // Найти все активные MONITOR-джобы с подпиской
    const activeJobs = await prisma.auditJob.findMany({
      where: {
        subscriptionActiveUntil: { gt: new Date() },
        OR:[{source:null},{source:{not:"qa-acceptance"}}],
        status: "COMPLETED",
        emailOptOut: false,
      },
      include:{queryResults:{select:{id:true,platform:true,query:true,response:true}}},
      orderBy: { completedAt: "desc" },
    })

    // Группируем по clientEmail — берём последний аудит на клиента
    const byClient = new Map<string, typeof activeJobs[number]>()
    for (const job of activeJobs) {
      if (!MONITOR_TIERS.has(job.subscriptionTier ?? "")) continue
      const scope=JSON.stringify([job.clientId,job.clientEmail,job.market,job.websiteUrl])
      if (!byClient.has(scope)) {
        byClient.set(scope, job)
      }
    }

    let alertsSent = 0
    let failures = 0

    for (const latestJob of byClient.values()) {
      try {
        const email=latestJob.clientEmail
        // Найти предыдущий завершённый аудит для этого клиента
        const history=await prisma.auditJob.findMany({where:{clientEmail:email,clientId:latestJob.clientId,market:latestJob.market,websiteUrl:latestJob.websiteUrl,status:"COMPLETED",completedAt:{lt:latestJob.completedAt??new Date()},OR:[{source:null},{source:{not:"qa-acceptance"}}]},include:{report:{select:{overallScore:true}},queryResults:{select:{id:true,platform:true,query:true,response:true}}},orderBy:{completedAt:"asc"}})
        const latestReport=await prisma.report.findUnique({where:{jobId:latestJob.id},select:{overallScore:true}})
        if(!latestReport)continue
        const current=canonicalReportMetrics({...latestJob,report:latestReport}).projection
        if(!current)continue
        const measuredHistory=history.flatMap(job=>{
          if(!job.report)return[]
          const canonical=canonicalReportMetrics(job).projection
          return canonical?[{...job,report:{overallScore:canonical.overallScore}}]:[]
        })
        const confirmation=confirmedDrop({...latestJob,report:{overallScore:current.overallScore}},measuredHistory,ALERT_THRESHOLD)
        if(!confirmation)continue
        const marker=`${confirmation.baseline.id}:${confirmation.first.id}:${latestJob.id}`
        if((latestJob.analysisSnapshot as {confirmedDropNotification?:string}|null)?.confirmedDropNotification===marker)continue
        const previousJob=confirmation.baseline
        const currentScore = current.overallScore
        const prevScore = previousJob.report!.overallScore
        const delta = currentScore - prevScore

        if (delta <= -ALERT_THRESHOLD) {
          console.log(`[monitoring-alerts] Score drop for ${email}: ${prevScore} → ${currentScore} (${delta})`)

          const { appUrl } = getMarketConfig(latestJob.market as Market)
          const reportUrl = `${appUrl}/report/${latestJob.id}?token=${latestJob.reportToken}`
          const unsub = `${appUrl}/api/audit/unsubscribe?jobId=${latestJob.id}`

          const message=alertEmail({market:latestJob.market as Market,
            to: email,
            companyName: latestJob.companyName,
            currentScore,
            prevScore,
            delta,
            reportUrl,
            unsub,
          })

          const delivered=await deliverConfirmedAlert(latestJob,marker,message,async idempotencyKey=>{
            const result=await getResend().emails.send(message,{idempotencyKey})
            if(result.error||!result.data?.id)throw Error("Alert delivery rejected or acceptance ID missing")
            return result.data.id
          })
          if(!delivered)continue
          // Telegram уведомление (admin)
          notifyScoreDrop({
            companyName: latestJob.companyName,
            email,
            currentScore,
            prevScore,
            delta,
          }).catch(console.error)

          alertsSent++
        }
      } catch (error) {
        failures++
        console.error(`[monitoring-alerts] Failed for job=${latestJob.id}:`, error instanceof Error ? error.message : "Unknown error")
      }
    }

    console.log(`[monitoring-alerts] Done. Alerts sent: ${alertsSent}/${byClient.size}; failures: ${failures}`)
    // Let Trigger retry failed deliveries within the existing bounded provider
    // window, after every other client has had a chance to complete. Sent jobs
    // retain their marker/idempotency state and are skipped on the retry.
    if(failures)throw Error(`Alert delivery not confirmed for ${failures} job(s); bounded idempotent retry required`)
    return { checked: byClient.size, alertsSent }
  },
})

function alertEmail(opts: {
  to: string
  market: Market
  companyName: string
  currentScore: number
  prevScore: number
  delta: number
  reportUrl: string
  unsub: string
}) {
  const { to, companyName, currentScore, prevScore, delta, reportUrl, unsub } = opts

  return {
    from: getMarketConfig(opts.market).fromEmail,
    to,
    subject: `⚠ AI-видимость упала — ${companyName} | ${prevScore} → ${currentScore} (${delta})`,
    html: `
<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a">
  <div style="text-align:center;padding:24px 0 16px">
    <p style="margin:0;font-size:11px;color:#999;text-transform:uppercase;letter-spacing:.1em">KaliGEO · Мониторинг</p>
    <h1 style="font-size:22px;font-weight:700;margin:8px 0 0">Падение AI-видимости</h1>
  </div>

  <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:24px;margin:16px 0;text-align:center">
    <p style="margin:0 0 12px;font-size:13px;color:#9a3412;text-transform:uppercase;letter-spacing:.08em;font-weight:600">${companyName}</p>
    <div style="display:flex;justify-content:center;align-items:center;gap:20px">
      <div>
        <p style="margin:0;font-size:11px;color:#9ca3af">БЫЛО</p>
        <p style="margin:4px 0 0;font-size:48px;font-weight:700;color:#9ca3af;line-height:1">${prevScore}</p>
      </div>
      <div style="font-size:28px;font-weight:700;color:#dc2626">${delta}</div>
      <div>
        <p style="margin:0;font-size:11px;color:#9ca3af">СТАЛО</p>
        <p style="margin:4px 0 0;font-size:48px;font-weight:700;color:#dc2626;line-height:1">${currentScore}</p>
      </div>
    </div>
    <p style="margin:16px 0 0;font-size:13px;color:#7c3aed">AI-видимость снизилась на ${Math.abs(delta)} пунктов</p>
  </div>

  <p style="font-size:14px;color:#374151;line-height:1.7">
    На сопоставимой панели снижение повторилось в отдельном полном аудите спустя не менее 24 часов. Причина изменения и статистическая значимость по этим данным не установлены.
  </p>

  <div style="text-align:center;margin:28px 0">
    <a href="${reportUrl}" style="display:inline-block;background:#0f172a;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px">
      Открыть отчёт →
    </a>
  </div>

  <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0">
  <p style="font-size:12px;color:#9ca3af;text-align:center">
    KaliGEO · Мониторинг AI-видимости<br>
    Настроить порог уведомлений → Личный кабинет · <a href="${unsub}" style="color:#9ca3af">Отписаться</a>
  </p>
</body>
</html>`,
  }
}
