import { createHash, randomUUID } from "node:crypto"
import { prisma } from "../prisma"
import type { Prisma } from "@prisma/client"
import type { SourceEvidence } from "./source-evidence"
import { createMeasurementPassport } from "./measurement-passport"

export const journalEnabled = () => process.env.MEASUREMENT_JOURNAL_ENABLED === "true"
export function observationId(jobId: string, platform: string, query: string, trial = 0, runKey = "audit") {
  if (!Number.isInteger(trial) || trial < 0) throw new Error("Invalid trial")
  return `observation_${createHash("sha256").update(JSON.stringify(runKey==="audit"?[jobId, platform, query, trial]:[jobId, platform, query, trial,runKey])).digest("hex")}`
}
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue
export interface JournalAnswer { response: string; evidence: SourceEvidence; observedAt?: Date }
/** A lease suppresses concurrent paid calls. A timeout/crash can be retried, not counted as a new trial. */
export async function obtainObservation(jobId: string, platform: string, query: string, work: () => Promise<JournalAnswer>, trial = 0, runKey = "audit"): Promise<JournalAnswer> {
  const id = observationId(jobId, platform, query, trial,runKey)
  const contract = createMeasurementPassport([platform], [query])
  const existing = await prisma.measurementObservation.upsert({ where: { id }, update: {}, create: {
    id, jobId, platform, query, trial, runKey, contract: json(contract),
  } })
  if ((existing.contract as {hash?: string}).hash !== contract.hash) throw new Error("Observation contract mismatch")
  if (existing.status === "COMPLETED" && existing.response !== null && existing.sourceEvidence !== null) {
    return { response: existing.response, evidence: existing.sourceEvidence as unknown as SourceEvidence, observedAt: existing.observedAt ?? undefined }
  }
  const token = randomUUID(), now = new Date()
  const claimed = await prisma.measurementObservation.updateMany({
    where: { id, status: { not: "COMPLETED" }, OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }] },
    data: { status: "RUNNING", leaseToken: token, leaseExpiresAt: new Date(now.getTime() + 180_000) },
  })
  if (!claimed.count) throw new Error("Observation already in progress")
  // Only one lease holder enters here; interrupted attempts stay in history.
  await prisma.measurementAttempt.updateMany({ where: { observationId: id, status: "RUNNING" }, data: { status: "ABANDONED", finishedAt: now } })
  await prisma.measurementAttempt.create({ data: { id: token, observationId: id } })
  try {
    const answer = await work()
    if (!answer.response.trim()&&!answer.evidence.responseMetadata?.completionStatus) throw new Error("Empty AI response")
    const observedAt = answer.observedAt ?? new Date()
    await prisma.$transaction(async tx => {
      const saved = await tx.measurementObservation.updateMany({ where: { id, leaseToken: token, status: "RUNNING" }, data: {
        status: "COMPLETED", response: answer.response, sourceEvidence: json(answer.evidence), observedAt, leaseToken: null, leaseExpiresAt: null,
      } })
      if (!saved.count) throw new Error("Observation lease lost")
      await tx.measurementAttempt.update({ where: { id: token }, data: { status: "COMPLETED", finishedAt: new Date() } })
    })
    return { ...answer, observedAt }
  } catch (error) {
    // Never persist upstream error messages: they may contain private provider details.
    await prisma.$transaction(async tx => {
      await tx.measurementObservation.updateMany({ where: { id, leaseToken: token }, data: { status: "FAILED", leaseToken: null, leaseExpiresAt: null } })
      await tx.measurementAttempt.updateMany({ where: { id: token, status: "RUNNING" }, data: { status: "FAILED", errorCode: "REQUEST_OR_PERSISTENCE_FAILED", finishedAt: new Date() } })
    })
    throw error
  }
}
