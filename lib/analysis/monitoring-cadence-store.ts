import { prisma } from "../prisma"
import type { MonitoringCadence, monitoringCadenceClaim } from "./monitoring-cadence"

type Claim=NonNullable<ReturnType<typeof monitoringCadenceClaim>>
/** CAS updates only the cadence JSON path, preserving concurrent writes to sibling evidence. */
export async function claimMonitoringCadence(job:{id:string;recurringFrequency:string|null;completedAt:Date|null;paidAt?:Date|null;subscriptionActiveUntil?:Date|null},claim:Claim){
 if(claim.next.policy){
  if(!job.paidAt||!job.subscriptionActiveUntil||!Number.isFinite(job.paidAt.getTime())||!Number.isFinite(job.subscriptionActiveUntil.getTime())||job.paidAt.toISOString()!==claim.next.periodStart||job.subscriptionActiveUntil.toISOString()!==claim.next.periodEnd)return false
  const won=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{monitoringCadence}',${JSON.stringify(claim.next)}::jsonb) WHERE id=${job.id} AND status='COMPLETED' AND (source IS NULL OR source<>'qa-acceptance') AND "recurringFrequency"=${job.recurringFrequency} AND "completedAt"=${job.completedAt} AND "paidAt"=${job.paidAt} AND "subscriptionActiveUntil"=${job.subscriptionActiveUntil} AND "subscriptionActiveUntil">(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AND COALESCE("analysisSnapshot"->'monitoringCadence','null'::jsonb)=${JSON.stringify(claim.expected)}::jsonb`
  return won===1
 }
 const won=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{monitoringCadence}',${JSON.stringify(claim.next)}::jsonb) WHERE id=${job.id} AND status='COMPLETED' AND (source IS NULL OR source<>'qa-acceptance') AND "recurringFrequency"=${job.recurringFrequency} AND "completedAt"=${job.completedAt} AND COALESCE("analysisSnapshot"->'monitoringCadence','null'::jsonb)=${JSON.stringify(claim.expected)}::jsonb`
 return won===1
}

/** A late worker cannot finalize a different attempt, even after a subsequent cadence claim. */
export async function finalizeMonitoringCadence(jobId:string,expected:MonitoringCadence,next:MonitoringCadence){
 const saved=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{monitoringCadence}',${JSON.stringify(next)}::jsonb) WHERE id=${jobId} AND "analysisSnapshot"->'monitoringCadence'=${JSON.stringify(expected)}::jsonb`
 return saved===1
}
