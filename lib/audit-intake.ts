import type { Prisma } from "@prisma/client"
import { prisma } from "./prisma"

// Keep retries from creating another invoice. Never return another browser's order ID.
export async function createPublicDraft(data: Prisma.AuditJobUncheckedCreateInput) {
  const { clientId, market, tier, websiteUrl, baselineJobId } = data
  if (!clientId || !market || !tier) throw Error("Missing order scope")
  const url = new URL(websiteUrl)
  url.hash = ""
  const canonical = url.href.replace(/\/$/, "")
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([clientId, market, tier, canonical, baselineJobId ?? null])},0))`
    const existing = await tx.auditJob.findFirst({
      where: {
        clientId,
        market,
        tier,
        baselineJobId: baselineJobId ?? null,
        websiteUrl: { in: [websiteUrl, canonical, canonical + "/"] },
        createdAt: { gte: new Date(Date.now() - 10 * 60000) },
        status: { not: "FAILED" },
      },
      select: { id: true },
    })
    if (existing) return null
    return tx.auditJob.create({ data })
  })
}
