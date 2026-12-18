/**
 * Shared logic for turning a successful MONITOR_* payment into an active Subscription row.
 * No-op for non-subscription tiers. Called from both the Alfa-Bank callback/status routes
 * and the YooKassa webhook — every path that can confirm a payment.
 */
import { prisma } from "@/lib/prisma"
import type { BillingProvider } from "./types"

const SUBSCRIPTION_TIERS = new Set(["MONITOR_START", "MONITOR_PRO", "MONITOR_AGENT"])

const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000

export async function activateSubscriptionForJob(params: {
  jobId: string
  clientId: string
  tier: string
  market: string
  provider: BillingProvider
  bindingId?: string
  paymentMethodId?: string
}): Promise<void> {
  const { jobId, clientId, tier, market, provider, bindingId, paymentMethodId } = params

  if (!SUBSCRIPTION_TIERS.has(tier)) return

  await prisma.$transaction(async (tx) => {
    // Serialize first payment callbacks for the same client, tier and market.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([clientId, tier, market])},0))`
    const job = await tx.auditJob.findUniqueOrThrow({
      where: { id: jobId },
      select: {
        clientId: true,
        market: true,
        tier: true,
        subscriptionId: true,
        paidAt: true,initialPeriods:true,
        subscriptionActiveUntil: true,
        recurringFrequency: true,
      },
    })
    if (!job.paidAt || job.clientId !== clientId || job.tier !== tier || job.market !== market)
      throw Error("Заказ не соответствует оплаченной подписке")
    if (job.subscriptionId) {
      const current = await tx.subscription.findUniqueOrThrow({ where: { id: job.subscriptionId } })
      if (current.status !== "PENDING_FIRST_PAYMENT") return
    }
    // One subscription per client+tier — reuse an existing non-canceled row if present
    // (e.g. retrying activation after a transient binding lookup failure).
    const existing = await tx.subscription.findFirst({
      where: { clientId, tier, market, status: { not: "CANCELED" } },
      orderBy: { createdAt: "desc" },
    })

    if (existing?.lastChargeError?.startsWith("RECONCILE:"))
      throw Error("Сначала сверьте списание по подписке")
    const prepaid=job.initialPeriods===3
    if(prepaid && existing && existing.id!==job.subscriptionId)throw Error("Повторная оплата подписки требует сверки")
    const hasPaymentMethod = !!(
      bindingId ||
      paymentMethodId ||
      existing?.bindingId ||
      existing?.paymentMethodId
    )
    const nextChargeAt = new Date((job.paidAt?.getTime() ?? Date.now()) + ONE_MONTH_MS)

    const subscription = existing
      ? await tx.subscription.update({
          where: { id: existing.id },
          data: {
            status: prepaid || hasPaymentMethod ? "ACTIVE" : "PENDING_FIRST_PAYMENT",
            bindingId: bindingId ?? existing.bindingId,
            paymentMethodId: paymentMethodId ?? existing.paymentMethodId,
            nextChargeAt: prepaid||hasPaymentMethod ? (existing.nextChargeAt ?? nextChargeAt) : existing.nextChargeAt,
            ...(prepaid?{prepaidRemaining:2,renewalDisabled:!hasPaymentMethod}:{}),
          },
        })
      : await tx.subscription.create({
          data: {
            clientId,
            tier,
            market,
            provider,
            status: prepaid || hasPaymentMethod ? "ACTIVE" : "PENDING_FIRST_PAYMENT",
            bindingId,
            paymentMethodId,
            nextChargeAt: prepaid || hasPaymentMethod ? nextChargeAt : null,
            ...(prepaid?{prepaidRemaining:2,renewalDisabled:!hasPaymentMethod}:{}),
          },
        })

    await tx.auditJob.update({
      where: { id: jobId },
      data: {
        subscriptionId: subscription.id,
        subscriptionTier: tier,
        subscriptionActiveUntil: job.subscriptionActiveUntil ?? subscription.nextChargeAt ?? nextChargeAt,
        ...(!job.subscriptionId && !job.recurringFrequency ? { recurringFrequency: "monthly" } : {}),
      },
    })
  })
}
