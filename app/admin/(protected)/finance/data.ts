import { prisma } from "@/lib/prisma"
import { isHistoricalTest } from "../stats"
import { economics, totals } from "@/lib/billing/owner-finance"
export async function financeData(
  market: string,
  filter: { job?: string; subscription?: string; from?: Date; to?: Date },
) {
  const [rate, orders] = await Promise.all([
    prisma.serviceInquiry.findFirst({
      where: { kind: "finance-fx-" + market },
      orderBy: { createdAt: "desc" },
      select: { payload: true, createdAt: true },
    }),
    prisma.auditJob.findMany({
      where: {
        market,
        ...(filter.job
          ? { id: filter.job }
          : filter.subscription
            ? { subscriptionId: filter.subscription }
            : { paidAt: { not: null, gte: filter.from, lt: filter.to } }),
      },
      select: {
        id: true,
        companyName: true,
        market: true,
        tier: true,
        source: true,
        status: true,
        paidAt: true,
        quotedMinor: true,
        ownerCosts: true,
        baselineJobId: true,
        aiUsage: true,
        subscriptionId: true,
        aiBudgetUsd: true,
        subscription: { select: { status: true, nextChargeAt: true } },
      },
      orderBy: [{ paidAt: "desc" }, { id: "desc" }],
    }),
  ])
  const fx = (rate?.payload as { fx?: number } | null)?.fx
  const rows = orders
    .filter(
      (o) =>
        filter.job ||
        (!isHistoricalTest(o.id) &&
          o.id !== process.env.BY_TEST_JOB_ID &&
          !["trial", "qa-acceptance"].includes(o.source ?? "")),
    )
    .map((o) => ({ ...o, calc: economics(o, fx) }))
  const subs = new Map<string, typeof rows>()
  for (const row of rows)
    if (row.subscriptionId) subs.set(row.subscriptionId, [...(subs.get(row.subscriptionId) ?? []), row])
  return { rows, fx, rateAt: rate?.createdAt, subs, summary: totals(rows.map((r) => r.calc)) }
}
