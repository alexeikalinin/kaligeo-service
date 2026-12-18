import type { Prisma } from "@prisma/client"
import { prisma } from "./prisma"

// No name or email heuristics. Never delete paid work or evidence through cleanup.
export const disposableDraft = {
  status: { in: ["FAILED", "PENDING_PAYMENT"] },
  paidAt: null,
  completedAt: null,
  subscriptionId: null,
  alfaBankOrderId: null,
  baselineJobId: null,
  report: null,
  queryResults: { none: {} },
  observations: { none: {} },
  followUpJobs: { none: {} },
  implementationJournal: null,
} satisfies Prisma.AuditJobWhereInput

export async function deleteDrafts(ids: string[]) {
  const unique = [...new Set(ids)]
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.auditJob.deleteMany({ where: { ...disposableDraft, id: { in: unique } } })
    if (count !== unique.length) throw new ProtectedAudit()
    return count
  })
}
export class ProtectedAudit extends Error {}
export const protectedMessage =
  "Удаление отменено. Доступны только неоплаченные черновики без банковского заказа, отчёта, ответов и истории."
