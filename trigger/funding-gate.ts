import { wait } from "@trigger.dev/sdk/v3"
import { awaitFunding } from "../lib/provider-funding"
import { ensurePlatformsReady, PlatformPreflightError } from "../lib/ai-clients/preflight"
import { notifyProviderReserve } from "../lib/notify"
import { prisma } from "../lib/prisma"

export class FundingRunStopped extends Error {}
export async function fundedPlatforms(
  jobId: string,
  platforms: string[],
  allowUnavailable = false,
  validation = false,
  force = false,
) {
  if (validation) return ensurePlatformsReady(jobId, platforms, { allowUnavailable })
  const check = (names: string[]) => ensurePlatformsReady(jobId, names, { allowUnavailable: true, force })
  const pause = async (blocked: string[], round: number) => {
    const minutes = [15, 45, 120, 240][Math.min(3, round)]
    const note =
      "Ожидаем пополнения или восстановления квоты API · " +
      blocked.join(", ") +
      " · повтор через " +
      minutes +
      " мин."
    const changed = await prisma.auditJob.updateMany({
      where: { id: jobId, status: { in: ["PENDING", "GENERATING_QUERIES", "EXECUTING_QUERIES", "ANALYZING"] } },
      data: { errorMessage: note },
    })
    if (!changed.count) throw new FundingRunStopped()
    if (round === 0 || round % 6 === 0)
      await notifyProviderReserve([note + " Заказ " + jobId]).catch(() =>
        console.error("Funding alert unavailable", jobId),
      )
    await wait.for({ minutes })
    const current = await prisma.auditJob.findUnique({
      where: { id: jobId },
      select: { status: true, errorMessage: true },
    })
    if (
      !current ||
      current.errorMessage !== note ||
      !["PENDING", "GENERATING_QUERIES", "EXECUTING_QUERIES", "ANALYZING"].includes(current.status)
    )
      throw new FundingRunStopped()
  }
  // A failed full survey request must pause even if a cheaper probe could still work.
  if (force) await pause(platforms, 0)
  const initial = await check(platforms)
  const results = await awaitFunding(
    initial,
    (blocked, round) => pause(blocked, round + (force ? 1 : 0)),
    check,
  )
  if (force || initial.some((r) => r.reason === "payment" || r.reason === "quota")) {
    await prisma.auditJob.updateMany({
      where: { id: jobId, errorMessage: { startsWith: "Ожидаем пополнения" } },
      data: { errorMessage: null },
    })
    await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{platformPreflight}',${JSON.stringify({ at: new Date().toISOString(), results })}::jsonb) WHERE id=${jobId}`
  }
  if (!allowUnavailable && results.some((r) => r.status !== "ok")) throw new PlatformPreflightError(results)
  return results
}
