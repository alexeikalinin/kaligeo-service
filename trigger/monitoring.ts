/**
 * monitoring — scheduled Trigger.dev task для еженедельного spot-check видимости.
 *
 * Находит аудиты с recurringFrequency = "weekly" | "monthly" | "quarterly"
 * у которых прошёл соответствующий период с последней проверки.
 *
 * Неполные проверки и единичные изменения не вызывают visibility-алерты.
 */

import { schedules } from "@trigger.dev/sdk/v3"
import { prisma } from "../lib/prisma"
import { runMonitoringAgent } from "../lib/agents/monitoring-agent"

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
        OR: [{ source: null }, { source: { not: "qa-acceptance" } }],
      },
      select: {
        id: true,
        companyName: true,
        clientEmail: true,
        reportToken: true,
        recurringFrequency: true,
        completedAt: true,
        followUpSentAt: true,  // используем как "последняя проверка мониторинга"
        tier: true,
        market: true,
      },
    })

    console.log(`[monitoring] Проверяем ${monitoredJobs.length} аудитов с мониторингом`)

    for (const job of monitoredJobs) {
      // Определяем нужно ли проверять сейчас
      const lastCheck = job.followUpSentAt ?? job.completedAt
      if (!lastCheck) continue

      const daysSinceCheck = Math.floor(
        (now.getTime() - lastCheck.getTime()) / (1000 * 60 * 60 * 24)
      )

      const intervalDays = {
        weekly: 7,
        monthly: 30,
        quarterly: 90,
      }[job.recurringFrequency!] ?? 30

      if (daysSinceCheck < intervalDays) continue  // ещё рано

      try {
        console.log(`[monitoring] Spot-check для ${job.companyName} (${job.id})`)

        const result = await runMonitoringAgent(job.id)
        results.push({ jobId: job.id, companyName: job.companyName, alertLevel: result.alertLevel })

        // One small-panel observation cannot establish a visibility drop.
        // Confirmation runs will be added with persisted trial identities.
        console.log(`[monitoring] ${result.alertLevel}: ${result.summary}`)
        if (result.alertLevel === "insufficient_data") continue

        // Обновляем время последней проверки
        await prisma.auditJob.update({
          where: { id: job.id },
          data: { followUpSentAt: now },
        })
      } catch (err) {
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
