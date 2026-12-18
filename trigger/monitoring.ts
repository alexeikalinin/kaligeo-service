/**
 * monitoring — scheduled Trigger.dev task для еженедельного spot-check видимости.
 *
 * Находит аудиты с recurringFrequency = "weekly" | "monthly" | "quarterly"
 * у которых прошёл соответствующий период с последней проверки.
 *
 * Неполные проверки и единичные изменения не вызывают visibility-алерты.
 */

import { schedules } from "@trigger.dev/sdk/v3"
import { TIER_CONFIG, getAvailableFrequencies, type Tier, type RecurringFrequency } from "../lib/gates"
import { prisma } from "../lib/prisma"
import { runMonitoringAgent } from "../lib/agents/monitoring-agent"
import { randomUUID } from "node:crypto"
import { completedMonitoringMeasurement, finishMonitoringCadence, monitoringCadenceClaim } from "../lib/analysis/monitoring-cadence"
import { claimMonitoringCadence, finalizeMonitoringCadence } from "../lib/analysis/monitoring-cadence-store"

export const monitoringTask = schedules.task({
  id: "monitoring-spot-check",
  // Запускается каждый день в 8:00 UTC, сам решает кого проверять
  cron: "0 8 * * *",
  maxDuration: 600,

  run: async () => {
    const now = new Date()
    const results: { jobId: string; companyName: string; alertLevel: string }[] = []

    // Находим аудиты с настроенным мониторингом
    const monitoredJobs = await prisma.auditJob.findMany({
      where: {
        recurringFrequency: { in: ["weekly", "monthly", "quarterly"] },
        status: "COMPLETED",
        tier: { in: (Object.keys(TIER_CONFIG) as Tier[]).filter(tier=>TIER_CONFIG[tier].hasMonitoringAlerts) },
        subscriptionActiveUntil: { gt: now },
        OR: [{ source: null }, { source: { not: "qa-acceptance" } }],
      },
      select: {
        id: true,
        companyName: true,
        clientEmail: true,
        reportToken: true,
        recurringFrequency: true,
        completedAt: true,
        analysisSnapshot: true,
        tier: true,
        subscriptionActiveUntil: true,
        paidAt: true,
        market: true,
      },
    })

    console.log(`[monitoring] Проверяем ${monitoredJobs.length} аудитов с мониторингом`)

    for (const job of monitoredJobs) {
      // Recurring full audits (15/30/50 questions) have their own pipeline.
      // A schedule on a one-off tier does not include an additional paid spot-check.
      if(!TIER_CONFIG[job.tier as Tier]?.hasMonitoringAlerts||!getAvailableFrequencies(job.tier as Tier).includes(job.recurringFrequency as RecurringFrequency))continue
      // A cancelled subscription can remain paid until this date. Its status
      // is not the entitlement boundary, and an expired period buys no probes.
      const paidUntil=job.subscriptionActiveUntil
      if(!paidUntil||!Number.isFinite(paidUntil.getTime())||paidUntil.getTime()<=now.getTime())continue
      const claim=monitoringCadenceClaim(job,now,randomUUID())
      if(!claim)continue
      let claimed=false
      async function finish(outcome:"completed"|"partial"|"failed",panel?:{before:number;after:number}){
        const record=finishMonitoringCadence(claim!.next,outcome,new Date())
        const saved=await finalizeMonitoringCadence(job.id,claim!.next,panel?{...record,panel}:record)
        if(!saved)console.warn(`[monitoring] Attempt metadata changed before finalization: ${job.id}`)
      }
      try {
        // Atomic per-cadence claim before any provider call; sibling snapshot fields are preserved.
        if(!await claimMonitoringCadence(job,claim))continue
        claimed=true
        console.log(`[monitoring] Spot-check для ${job.companyName} (${job.id})`)

        const result = await runMonitoringAgent(job.id,claim.cycleKey)
        results.push({ jobId: job.id, companyName: job.companyName, alertLevel: result.alertLevel })

        // Attempt cooldown applies even to incomplete results; success remains a separate timestamp.
        console.log(`[monitoring] ${result.alertLevel}: ${result.summary}`)
        if(completedMonitoringMeasurement(result)){
          await finish("completed",{before:result.panelBaselineRate!,after:result.panelCurrentRate!})
        }else await finish("partial")
      } catch (err) {
        if(claimed){try{await finish("failed")}catch{console.error(`[monitoring] Could not finalize attempt metadata: ${job.id}`)}}
        console.error(`[monitoring] Ошибка для ${job.id}:`, err)
      }
    }

    const warns = results.filter((r) => r.alertLevel === "warn").length
    const criticals = results.filter((r) => r.alertLevel === "critical").length

    console.log(
      `[monitoring] Готово. Проверено: ${results.length}, предупреждений: ${warns}, критических: ${criticals}`
    )

    return { checked: results.length, warns, criticals }
  },
})
