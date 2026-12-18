import { createHash } from "node:crypto"
import type { Prisma } from "@prisma/client"
import { prisma } from "../prisma"
import type { AnswerMeasurementRecord } from "./measure-response"

/** Single-answer provenance projection, not an attempt journal. Both writes commit together. */
export async function persistMeasuredAnswer(create:Prisma.QueryResultUncheckedCreateInput,measurement:AnswerMeasurementRecord){
 const hash=createHash("sha256").update(create.response).digest("hex")
 const time=new Date(create.createdAt as Date|string)
 if(measurement.version!=="answer-measurement-v1"||measurement.runKey!=="audit"||measurement.trial!==0||measurement.responseHash!==hash||!measurement.observedAt||!Number.isFinite(time.getTime())||time.toISOString()!==measurement.observedAt)throw Error("Answer provenance does not match projection")
 const surfaces=measurement.requestContract.surfaces
 if(surfaces.length!==1||surfaces[0].platform!==create.platform||measurement.requestContract.panelHash!==createHash("sha256").update(JSON.stringify([create.query])).digest("hex"))throw Error("Answer provenance request mismatch")
 const id=create.id
 if(typeof id!=="string"||!id)throw Error("Stable answer identity required")
 return prisma.$transaction(async tx=>{
  const row=await tx.queryResult.upsert({where:{id},update:{},create})
  if(row.jobId!==create.jobId||row.platform!==create.platform||row.query!==create.query||row.response!==create.response||row.createdAt.toISOString()!==measurement.observedAt)throw Error("Existing answer differs; provenance cannot be overwritten")
  const entry=JSON.stringify({answerId:id,jobId:row.jobId,platform:row.platform,query:row.query,...measurement})
  // Replaying the same journal response creates a fresh passport serialization time.
  // Preserve the first complete record; only that non-semantic clock may differ.
  const count=await tx.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{answerProvenance}',COALESCE("analysisSnapshot"->'answerProvenance','{}'::jsonb)||jsonb_build_object(${id}::text,COALESCE("analysisSnapshot"->'answerProvenance'->${id}::text,${entry}::jsonb))) WHERE id=${row.jobId} AND ("analysisSnapshot"->'answerProvenance'->${id}::text IS NULL OR (("analysisSnapshot"->'answerProvenance'->${id}::text) #- '{requestContract,recordedAt}')=(${entry}::jsonb #- '{requestContract,recordedAt}'))`
  if(count!==1)throw Error("Answer provenance conflict")
  return row
 }, { maxWait: 10_000, timeout: 30_000 })
}

/** Latest diagnostic per scoped request; never a successful answer or an attempt history. */
export async function persistMeasurementDiagnostic(jobId:string,platform:string,query:string,contract:AnswerMeasurementRecord["requestContract"],measurement:AnswerMeasurementRecord|null,response:string|null){
 const id=createHash("sha256").update(JSON.stringify([platform,query,"audit",0])).digest("hex")
 const diagnostic={version:"answer-diagnostic-v1",platform,query,runKey:"audit",trial:0,requestContract:contract,status:measurement?"rejected":"transport-error",observedAt:measurement?.observedAt??new Date().toISOString(),measurement,response,errorCode:measurement?"response-ineligible":"provider-request-failed"}
 const encoded=JSON.stringify(diagnostic)
 const count=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{measurementDiagnostics}',COALESCE("analysisSnapshot"->'measurementDiagnostics','{}'::jsonb)||jsonb_build_object(${id}::text,${encoded}::jsonb)) WHERE id=${jobId}`
 if(count!==1)throw Error("Could not persist measurement diagnostic")
}
