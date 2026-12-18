import {monitorPrice} from "../lib/billing/monitor-price"
/**
 * Daily cron that charges due MONITOR_* subscriptions and, on success, spins up the next
 * audit for them. Complements trigger/follow-up-scheduler.ts, which handles the free
 * 30-day re-audit reminder for one-off (non-subscription) clients — that loop explicitly
 * excludes subscriptionId-linked jobs so the two never double-fire on the same audit.
 */
import { createHash } from "node:crypto"
import { idempotencyKeys, schedules, tasks } from "@trigger.dev/sdk/v3"
import { prisma } from "../lib/prisma"
import { getAvailableFrequencies, type Tier } from "../lib/gates"
import type { auditPipeline } from "./audit-pipeline"
import { chargeBinding, merchantForMarket } from "../lib/billing/alfabank"
import { chargeSavedMethod } from "../lib/billing/yookassa"
import {
  notifySubscriptionCharged,
  notifySubscriptionPastDue,
  notifySubscriptionCanceled,
} from "../lib/notify"

const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000
const ONE_DAY_MS = 24 * 60 * 60 * 1000
const MAX_RETRIES = 3
const PAST_DUE_GRACE_MS = 7 * ONE_DAY_MS

export async function dispatchRenewal(jobId: string) {
  await tasks.trigger<typeof auditPipeline>(
    "audit-pipeline",
    { jobId },
    { idempotencyKey: await idempotencyKeys.create("renewal-" + jobId, { scope: "global" }) },
  )
  await prisma.auditJob.updateMany({
    where: { id: jobId, source: "renewal-pending" },
    data: { source: "renewal" },
  })
}

export const recoverRenewals = schedules.task({
  id: "recover-paid-renewals",
  cron: "*/10 * * * *",
  run: async () => {
    const jobs = await prisma.auditJob.findMany({
      where: {
        source: "renewal-pending",
        status: "PENDING",
        subscriptionId: { not: null },
        paidAt: { not: null },
        createdAt: { lt: new Date(Date.now() - 300000) },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
      take: 50,
    })
    for (const job of jobs) {
      try {
        await dispatchRenewal(job.id)
      } catch {
        console.error("[renewal] dispatch pending", job.id)
      }
    }
    return { checked: jobs.length }
  },
})

export const subscriptionBilling = schedules.task({
  id: "subscription-billing",
  // Запускается каждый день в 7:00 UTC (до follow-up-scheduler, идущего в 9:00)
  cron: "0 7 * * *",

  run: async () => {
    const now = new Date()

    const due = await prisma.subscription.findMany({
      where: {
        status: "ACTIVE",
        nextChargeAt: { lte: now },
        OR: [{prepaidRemaining:{gt:0}}, {renewalDisabled:false,OR:[{ bindingId: { not: null } }, { paymentMethodId: { not: null } }]}],
      },
      include: { client: true },
    })

    console.log(`[subscription-billing] ${due.length} subscriptions due`)

    let charged = 0
    let failed = 0

    for (const sub of due) {
      const amount = monitorPrice(sub.tier,sub.market)?.amount
      if (!amount) {
        console.error(`[subscription-billing] Unknown tier price for ${sub.tier}, skipping ${sub.id}`)
        continue
      }

      if (!sub.nextChargeAt || !["by", "ru"].includes(sub.market)) continue
      const prepaid=sub.prepaidRemaining>0
      if(!prepaid && sub.renewalDisabled)continue
      if (!prepaid &&
        !(
          (sub.provider === "alfabank" && sub.bindingId) ||
          (sub.provider === "yookassa" && sub.paymentMethodId && sub.market === "ru")
        )
      )
        continue
      const key = createHash("sha256")
        .update(sub.id + ":" + sub.nextChargeAt.toISOString())
        .digest("hex")
        .slice(0, 24)
      const orderNumber = "sub-" + key
      // Fail closed after a timeout or crash. Only a reconciled decline permits a new bank attempt.
      const claim = prepaid ? {count:1} : await prisma.subscription.updateMany({
        where: { id: sub.id, status: "ACTIVE", nextChargeAt: sub.nextChargeAt, updatedAt: sub.updatedAt },
        data: { nextChargeAt: null, lastChargeError: "RECONCILE:" + orderNumber },
      })
      if (claim.count !== 1) continue
      const description = `KaliGEO — подписка ${sub.tier}, ${sub.client.companyName}`

      let result: { ok: boolean; error?: string; uncertain?: boolean }

      try {
        if(prepaid)result={ok:true}
        else if (sub.provider === "yookassa" && sub.paymentMethodId) {
          result = await chargeSavedMethod({
            amount,
            currency: "RUB",
            paymentMethodId: sub.paymentMethodId,
            description,
            metadata: { subscriptionId: sub.id },
            idempotenceKey: orderNumber,
          })
        } else if (sub.provider === "alfabank" && sub.bindingId) {
          result = await chargeBinding({
            merchant: merchantForMarket(sub.market),
            bindingId: sub.bindingId,
            amount,
            currency: sub.market === "ru" ? "643" : "933",
            orderNumber,
            description,
          })
        } else {
          console.error(`[subscription-billing] Subscription ${sub.id} has no usable payment method`)
          continue
        }
      } catch {
        result = { ok: false, uncertain: true }
      }

      if (result.uncertain) {
        failed++
        console.error("[subscription-billing] Reconcile bank order", orderNumber)
        continue
      }
      if (result.ok) {
        if(!prepaid)charged++

        const lastJob = await prisma.auditJob.findFirst({
          where: {
            subscriptionId: sub.id,
            status: "COMPLETED",
            tier: sub.tier as Tier,
            clientId: sub.clientId,
            clientEmail: sub.client.email,
            market: sub.market,
          },
          orderBy: { createdAt: "desc" },
        })

        const websiteUrl = lastJob?.websiteUrl ?? sub.client.websiteUrl ?? ""
        // Renew the user's existing schedule only inside this subscription's
        // current scope and tariff. A cancelled (null) schedule stays disabled.
        const sameScheduleScope =
          !!lastJob &&
          lastJob.subscriptionId === sub.id &&
          lastJob.clientId === sub.clientId &&
          lastJob.clientEmail === sub.client.email &&
          lastJob.market === sub.market &&
          !!websiteUrl.trim() &&
          lastJob.websiteUrl === websiteUrl
        const recurringFrequency = sameScheduleScope
          ? (getAvailableFrequencies(sub.tier as Tier).find(
              (frequency) => frequency === lastJob.recurringFrequency,
            ) ?? null)
          : null

        const newJob = await prisma.$transaction(async (tx) => {
          if(prepaid){
            const reserved=await tx.subscription.updateMany({where:{id:sub.id,status:"ACTIVE",updatedAt:sub.updatedAt,nextChargeAt:sub.nextChargeAt,prepaidRemaining:sub.prepaidRemaining},data:{prepaidRemaining:{decrement:1}}})
            if(!reserved.count)return null
          }
          const created = await tx.auditJob.create({
            data: {
              id: "c" + key,
              source: "renewal-pending",
              selectedPlatforms: lastJob?.selectedPlatforms ?? [],
              clientEmail: sub.client.email,
              websiteUrl,
              companyName: sub.client.companyName,
              niche: lastJob?.niche ?? "",
              competitors: lastJob?.competitors ?? [],
              tier: sub.tier as never,
              market: sub.market,
              clientId: sub.clientId,
              subscriptionId: sub.id,
              subscriptionTier: sub.tier,
              subscriptionActiveUntil: new Date(now.getTime() + ONE_MONTH_MS),
              recurringFrequency,
              aiBudgetUsd: sameScheduleScope ? lastJob.aiBudgetUsd : null,
              baselineJobId: lastJob?.id,
              adminNotes: prepaid?"Период оплачен в составе стартового пакета":`Автосписание по подписке ${sub.id}`,
              paidAt: now,
              quotedMinor: prepaid?0:amount,
              status: "PENDING",
            },
          })

          await tx.subscription.update({
            where: { id: sub.id },
            data: {
              nextChargeAt: prepaid&&sub.renewalDisabled&&sub.prepaidRemaining===1?null:new Date(now.getTime() + ONE_MONTH_MS),
              ...(prepaid?(sub.renewalDisabled&&sub.prepaidRemaining===1?{status:"CANCELED",canceledAt:sub.canceledAt??now}:{}):{lastChargeAt:now}),
              lastChargeError: null,
              failedChargeCount: 0,
            },
          })

          return created
        })
        if(!newJob)continue
        try {
          await dispatchRenewal(newJob.id)
        } catch {
          console.error("[renewal] dispatch pending", newJob.id)
        }

        if(prepaid)continue
        notifySubscriptionCharged({
          market: sub.market as "by" | "ru",
          companyName: sub.client.companyName,
          tier: sub.tier,
          jobId: newJob.id,
        }).catch(console.error)

        console.log(`[subscription-billing] Charged subscription ${sub.id}, created job ${newJob.id}`)
      } else {
        failed++
        const failedChargeCount = sub.failedChargeCount + 1

        if (failedChargeCount >= MAX_RETRIES) {
          await prisma.subscription.updateMany({
            where: { id: sub.id, status: "ACTIVE", lastChargeError: "RECONCILE:" + orderNumber },
            data: { status: "PAST_DUE", failedChargeCount, lastChargeError: result.error },
          })
          notifySubscriptionPastDue({
            market: sub.market as "by" | "ru",
            companyName: sub.client.companyName,
            email: sub.client.email,
            tier: sub.tier,
            error: result.error ?? "unknown",
          }).catch(console.error)
        } else {
          await prisma.subscription.updateMany({
            where: { id: sub.id, status: "ACTIVE", lastChargeError: "RECONCILE:" + orderNumber },
            data: {
              nextChargeAt: new Date(now.getTime() + ONE_DAY_MS),
              failedChargeCount,
              lastChargeError: result.error,
            },
          })
        }

        console.error(`[subscription-billing] Charge failed for subscription ${sub.id}: ${result.error}`)
      }
    }

    // Auto-cancel subscriptions stuck PAST_DUE beyond the grace period
    const staleCutoff = new Date(now.getTime() - PAST_DUE_GRACE_MS)
    const stale = await prisma.subscription.findMany({
      where: { status: "PAST_DUE", updatedAt: { lte: staleCutoff } },
      include: { client: true },
    })

    for (const sub of stale) {
      await prisma.subscription.updateMany({
        where: { id: sub.id, status: "PAST_DUE", updatedAt: sub.updatedAt },
        data: { status: "CANCELED", canceledAt: now },
      })
      notifySubscriptionCanceled({
        companyName: sub.client.companyName,
        email: sub.client.email,
        tier: sub.tier,
        reason: "payment_failed",
      }).catch(console.error)
    }

    return { due: due.length, charged, failed, autoCanceled: stale.length }
  },
})
