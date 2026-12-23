import {recordProviderFailure} from "../ai-clients/provider-failure"
import { persistMeasurementDiagnostic } from "./answer-provenance"
import { createHash } from "node:crypto"
import type { CompletionStatus, ResponseMetadata } from "../ai-clients/types"
import { isSearchPlatform, SEARCH_MEASUREMENT_CONFIG } from "../ai-clients/search-config"
import { SEARCH_AI_CLIENTS } from "../ai-clients/search-clients"
import { AI_CLIENTS } from "../ai-clients"
import { responseEligibility } from "../ai-clients/response-metadata"
import { measurementConfig, measurementSystemPrompt } from "../ai-clients/measurement-config"
import { meteredAiCall } from "./ai-meter"
import { withInternalUsage } from "./internal-usage"
import { journalEnabled, obtainObservation, observationId } from "./measurement-journal"
import { createMeasurementPassport } from "./measurement-passport"
import { buildSourceEvidence, type SourceEvidence } from "./source-evidence"

/** Missing upstream fields are explicit unknowns, never inferred from today's configuration. */
function metadataContract(value:ResponseMetadata|undefined):ResponseMetadata {
 const text=(v:unknown)=>typeof v==="string"&&v.trim()?v:null
 const count=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:null
 const statuses:CompletionStatus[]=["normal","truncated","refusal","filtered","tool_call","unknown"]
 return {completionStatus:value?.completionStatus&&statuses.includes(value.completionStatus)?value.completionStatus:"unknown",
  resolvedModel:text(value?.resolvedModel),requestId:text(value?.requestId),responseId:text(value?.responseId),
  finishReason:text(value?.finishReason),filterReason:text(value?.filterReason),
  truncated:typeof value?.truncated==="boolean"?value.truncated:null,refusal:typeof value?.refusal==="boolean"?value.refusal:null,
  inputTokens:count(value?.inputTokens),outputTokens:count(value?.outputTokens)}
}
export interface AnswerMeasurementRecord {
 version:"answer-measurement-v1"
 requestContract:ReturnType<typeof createMeasurementPassport>
 runKey:string
 trial:number
 journalPersisted:boolean
 observationId:string|null
 observedAt:string|null
 responseHash:string
 sourceEvidence:SourceEvidence
}

export async function measureResponse(jobId:string,platform:string,query:string,trial=0,runKey="audit",purpose?:"paid-panel"){
 if(typeof jobId!=="string"||!jobId.trim()||typeof query!=="string"||!query.trim()||typeof runKey!=="string"||!runKey.trim()||!Number.isInteger(trial)||trial<0)throw new Error("Invalid measurement identity")
 const search=isSearchPlatform(platform)
 const paid=purpose==="paid-panel"&&((runKey==="paid-v1"&&!search&&trial>0&&trial<=4)||(runKey==="search:paid-v1"&&search&&trial===0&&platform.startsWith("OPENAI_SEARCH_")))
 const persisted=journalEnabled()||paid
 if(search&&!paid&&(process.env.SEARCH_PILOT_ENABLED!=="true"||!persisted||!runKey.startsWith("search:")))throw new Error("Search requires an enabled isolated pilot journal")
 const aiClient=search?SEARCH_AI_CLIENTS[platform]:AI_CLIENTS[platform]
 if(!aiClient)throw new Error("Unknown platform")
 // A paid text-only request cannot establish the response contract. Fail before spending.
 if(!aiClient.queryMeasured)throw new Error("Measured response contract unavailable for platform")
 const queryMeasured=aiClient.queryMeasured.bind(aiClient)
 const config=measurementConfig(platform)
 const systemPrompt=measurementSystemPrompt(platform)
 const requestContract=createMeasurementPassport([platform],[query])
 const reserveUsd=search?SEARCH_MEASUREMENT_CONFIG[platform].reserveUsd:0.05
 if(runKey!=="audit"&&!persisted)throw new Error("Monitoring requires journal")
 const request=async()=>{
  const options={signal:AbortSignal.timeout(120_000)}
  const measured=await withInternalUsage(jobId,`platform/${platform}`,()=>meteredAiCall(platform,config.model??"provider-managed-unversioned",reserveUsd,()=>queryMeasured(query,systemPrompt,options)))
  if(typeof measured?.response!=="string")throw new Error("Invalid measured response contract")
  return {response:measured.response,evidence:{...buildSourceEvidence(measured.response,measured.citations,config.nativeCitations),responseMetadata:metadataContract(measured.metadata),...(measured.searchExecution?{searchExecution:measured.searchExecution}:{})},observedAt:new Date()}
 }
 // Raw evidence is saved before eligibility/projection; refused/filtered/truncated responses remain inspectable.
 let answer:Awaited<ReturnType<typeof request>>
 try{answer=persisted?await obtainObservation(jobId,platform,query,request,trial,runKey) as Awaited<ReturnType<typeof request>>:await request()}catch(error){await recordProviderFailure(platform,error);if(!persisted)await persistMeasurementDiagnostic(jobId,platform,query,requestContract,null,null);throw error}
 const evidence={...answer.evidence,responseMetadata:metadataContract(answer.evidence.responseMetadata)}
 const measurement:AnswerMeasurementRecord={version:"answer-measurement-v1",requestContract,runKey,trial,journalPersisted:persisted,
  observationId:persisted?observationId(jobId,platform,query,trial,runKey):null,observedAt:answer.observedAt?.toISOString()??null,
  responseHash:createHash("sha256").update(answer.response).digest("hex"),sourceEvidence:evidence}
 try{
 if(search&&evidence.searchExecution?.status!=="completed")throw new Error("Search execution not confirmed")
 if(evidence.responseMetadata.truncated)throw new Error("Truncated provider response: not eligible for a complete audit")
 const quality=responseEligibility(evidence.responseMetadata,answer.response)
 if(!quality.mention)throw new Error(`Response not eligible for visibility measurement: ${quality.status}`)
 }catch(error){if(!persisted)await persistMeasurementDiagnostic(jobId,platform,query,requestContract,measurement,answer.response);throw error}
 return {...answer,evidence,measurement}
}
