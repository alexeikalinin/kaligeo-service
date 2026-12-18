import { createHash, randomUUID } from "node:crypto"
import { prisma } from "../prisma"
import type { Prisma } from "@prisma/client"
import type { SourceEvidence } from "./source-evidence"
import { createMeasurementPassport } from "./measurement-passport"

export const journalEnabled = () => process.env.MEASUREMENT_JOURNAL_ENABLED === "true"
export function observationId(jobId: string, platform: string, query: string, trial = 0, runKey = "audit") {
  if (![jobId, platform, query, runKey].every(value=>typeof value==="string"&&value.trim())) throw new Error("Invalid observation identity")
  if (!Number.isInteger(trial) || trial < 0) throw new Error("Invalid trial")
  return `observation_${createHash("sha256").update(JSON.stringify(runKey==="audit"?[jobId, platform, query, trial]:[jobId, platform, query, trial,runKey])).digest("hex")}`
}
function canonicalContract(value:unknown):string {
  if(value===null||typeof value!=="object")return JSON.stringify(value)
  if(Array.isArray(value))return `[${value.map(canonicalContract).join(",")}]`
  return `{${Object.entries(value).filter(([key])=>key!=="recordedAt").sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>`${JSON.stringify(key)}:${canonicalContract(item)}`).join(",")}}`
}
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue
export interface JournalAnswer { response: string; evidence: SourceEvidence; observedAt?: Date }
/** A lease suppresses concurrent paid calls. A timeout/crash can be retried, not counted as a new trial. */
export async function obtainObservation(jobId: string, platform: string, query: string, work: () => Promise<JournalAnswer>, trial = 0, runKey = "audit"): Promise<JournalAnswer> {
  const id = observationId(jobId, platform, query, trial,runKey)
  const contract = createMeasurementPassport([platform], [query])
  const existing = await (async()=>{
    try{return await prisma.measurementObservation.upsert({ where: { id }, update: {}, create: {
      id, jobId, platform, query, trial, runKey, contract: json(contract),
    } })}catch(error){
      // Concurrent empty-update upserts may race at INSERT in Prisma 7.
      // Re-read the winner; contract validation and the lease still decide who works.
      if(!error||typeof error!=="object"||!("code" in error)||error.code!=="P2002")throw error
      const winner=await prisma.measurementObservation.findUnique({where:{id}})
      if(!winner)throw error
      return winner
    }
  })()
  if (existing.jobId!==jobId||existing.platform!==platform||existing.query!==query||existing.trial!==trial||existing.runKey!==runKey||canonicalContract(existing.contract)!==canonicalContract(contract)) throw new Error("Observation contract mismatch")
  if (existing.status === "COMPLETED" && existing.response !== null && existing.sourceEvidence !== null) {
    const evidence=existing.sourceEvidence as unknown as SourceEvidence
    if(!existing.observedAt||!Number.isFinite(existing.observedAt.getTime())||typeof existing.response!=="string"||evidence.version!=="source-evidence-v1"||typeof evidence.nativeSupported!=="boolean"||!Array.isArray(evidence.links))throw new Error("Cached observation evidence contract unavailable")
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
    // Persistence only: no provider call is held inside this bounded transaction.
    await prisma.$transaction(async tx => {
      const saved = await tx.measurementObservation.updateMany({ where: { id, leaseToken: token, status: "RUNNING" }, data: {
        status: "COMPLETED", response: answer.response, sourceEvidence: json(answer.evidence), observedAt, leaseToken: null, leaseExpiresAt: null,
      } })
      if (!saved.count) throw new Error("Observation lease lost")
      await tx.measurementAttempt.update({ where: { id: token }, data: { status: "COMPLETED", finishedAt: new Date() } })
    }, { maxWait: 10_000, timeout: 30_000 })
    return { ...answer, observedAt }
  } catch (error) {
    // Never persist upstream error messages: they may contain private provider details.
    await prisma.$transaction(async tx => {
      await tx.measurementObservation.updateMany({ where: { id, leaseToken: token }, data: { status: "FAILED", leaseToken: null, leaseExpiresAt: null } })
      await tx.measurementAttempt.updateMany({ where: { id: token, status: "RUNNING" }, data: { status: "FAILED", errorCode: "REQUEST_OR_PERSISTENCE_FAILED", finishedAt: new Date() } })
    }, { maxWait: 10_000, timeout: 30_000 })
    throw error
  }
}
