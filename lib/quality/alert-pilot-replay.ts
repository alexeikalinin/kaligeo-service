import { createHash } from "node:crypto"
import { z } from "zod"
import { canonicalReportMetrics } from "../report/geo-payload"
import { comparableSeries, confirmedDrop, sameMeasurementScope, type SeriesJob } from "../analysis/measurement-series"

const digest=z.string().regex(/^[a-f0-9]{64}$/)
const text=z.string().trim().min(1).max(1000)
const date=z.string().datetime({offset:true})
const wave=z.object({id:text,companyName:text,clientId:text.nullable(),clientEmail:z.string().email().max(320),websiteUrl:z.string().url().max(2000),market:text,status:z.literal("COMPLETED"),completedAt:date,selectedPlatforms:z.array(text).min(1).max(20),generatedQueries:z.array(text).min(1).max(200),analysisSnapshot:z.record(z.string(),z.unknown()),queryResults:z.array(z.object({id:text,platform:text,query:text,response:z.string().max(200000),createdAt:date.optional()}).strict()).max(4000)}).strict()
const labels=z.object({source:z.enum(["synthetic","independent-human"]),annotatorId:text,reviewerId:text,ruleAuthorId:text,reviewRecordHash:digest,annotatedAt:date,items:z.array(z.object({waveId:text,event:z.enum(["drop","no-drop","unknown"])}).strict()).max(200)}).strict()
export const alertReplaySchema=z.object({version:z.literal("alert-pilot-replay-input-v1"),source:z.enum(["synthetic","real-observations"]),purpose:z.enum(["calibration","heldout"]),protocolRegisteredAt:date,frozenAt:date,observationsHash:digest,labelsHash:digest.nullable(),waves:z.array(wave).min(1).max(200),labels:labels.nullable()}).strict()
function stable(value:unknown):string {
 if(value===null||typeof value!=="object")return JSON.stringify(value)
 if(Array.isArray(value))return `[${value.map(stable).join(",")}]`
 return `{${Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,v])=>`${JSON.stringify(key)}:${stable(v)}`).join(",")}}`
}
/** Hash the exact frozen JSON payload, without clock, environment or provider defaults. */
export const alertReplayHash=(value:unknown)=>createHash("sha256").update(stable(value)).digest("hex")
export const ALERT_REPLAY_RULE={version:"confirmed-drop-replay-v1",thresholdPoints:10,minConfirmationHours:24} as const

/** Offline descriptive evaluation only. Never sends mail, queries a DB or admits a pilot. */
export function replayAlertPilot(raw:unknown){
 if(Buffer.byteLength(JSON.stringify(raw),"utf8")>10*1024*1024)throw Error("Replay input exceeds 10 MiB")
 const input=alertReplaySchema.parse(raw)
 if(input.observationsHash!==alertReplayHash(input.waves)||input.labelsHash!==(input.labels?alertReplayHash(input.labels):null))throw Error("Frozen observation/label hash mismatch")
 if(Date.parse(input.protocolRegisteredAt)>=Date.parse(input.frozenAt))throw Error("Protocol must be registered before observations are frozen")
 const ids=new Set(input.waves.map(w=>w.id))
 if(ids.size!==input.waves.length||input.waves.reduce((n,w)=>n+w.queryResults.length,0)>20000)throw Error("Duplicate wave IDs or too many answers")
 for(const w of input.waves){
  if(Date.parse(w.completedAt)>Date.parse(input.frozenAt))throw Error("Observation postdates freeze")
  if(input.purpose==="heldout"&&Date.parse(input.protocolRegisteredAt)>=Date.parse(w.completedAt))throw Error("Heldout protocol must predate completed observations")
  if(new Set(w.generatedQueries).size!==w.generatedQueries.length||new Set(w.selectedPlatforms).size!==w.selectedPlatforms.length||new Set(w.queryResults.map(row=>row.id)).size!==w.queryResults.length)throw Error("Duplicate panel/answer identity")
 }
 if(input.labels){
  if(new Set(input.labels.items.map(l=>l.waveId)).size!==input.labels.items.length||input.labels.items.some(l=>!ids.has(l.waveId)))throw Error("Duplicate or unknown label wave")
  if(Date.parse(input.labels.annotatedAt)<Date.parse(input.frozenAt))throw Error("Labels must follow the frozen observations")
  if(input.source==="synthetic"&&input.labels.source!=="synthetic"||input.source==="real-observations"&&input.labels.source!=="independent-human")throw Error("Label source must match observation source")
  if(input.labels.source==="independent-human"&&new Set([input.labels.annotatorId,input.labels.reviewerId,input.labels.ruleAuthorId]).size!==3)throw Error("Independent labels require separate author, annotator and reviewer")
 }
 const byId=new Map(input.waves.map(w=>[w.id,w]))
 function knownOrigin(id:string){
  const visited=new Set<string>()
  while(!visited.has(id)){
   visited.add(id)
   const current=byId.get(id)
   if(!current)return false
   const origin=current.analysisSnapshot.baselineSourceJobId
   if(origin==null||origin===id)return true
   if(typeof origin!=="string"||!origin.trim())return false
   id=origin
  }
  return false
 }
 const waves=input.waves.map(w=>{
  const {payload,projection}=canonicalReportMetrics(w)
  return {job:{...w,completedAt:new Date(w.completedAt),report:projection?{overallScore:projection.overallScore}:null} as SeriesJob,state:payload.state,coverage:payload.discovery.coverage.value}
 }).sort((a,b)=>a.job.completedAt!.getTime()-b.job.completedAt!.getTime()||(a.job.id<b.job.id?-1:a.job.id>b.job.id?1:0))
 const decisions=waves.map((current,index)=>{
  const latest=current.job,earlier=waves.slice(0,index).filter(w=>w.job.completedAt!.getTime()<latest.completedAt!.getTime())
  const complete=earlier.filter(w=>w.state==="measured"),resolved=complete.filter(w=>knownOrigin(w.job.id)),compatible=resolved.filter(w=>sameMeasurementScope(latest,w.job))
  const series=comparableSeries(latest,[...compatible.map(w=>w.job),latest]),position=series.findIndex(w=>w.id===latest.id)
  let reason:string|null=current.state!=="measured"?"incomplete-current":!knownOrigin(latest.id)?"unresolved-or-cyclic-origin":!sameMeasurementScope(latest,latest)?"unverified-current-contract":position<0?"reused-or-cyclic-observation":position<2?"insufficient-independent-history":null
  if(!reason&&series[position].completedAt!.getTime()-series[position-1].completedAt!.getTime()<86400000)reason="confirmation-under-24-hours"
  const confirmation=reason?null:confirmedDrop(latest,compatible.map(w=>w.job),ALERT_REPLAY_RULE.thresholdPoints)
  const decision=reason?"unavailable":confirmation?"alert":"no-alert"
  const label=input.labels?.items.find(l=>l.waveId===latest.id)?.event??null
  return {waveId:latest.id,decision,reason,coveragePercent:current.coverage,earlierIncomplete:earlier.length-complete.length,earlierUnresolvedOrigins:complete.length-resolved.length,earlierIncompatible:resolved.length-compatible.length,independentHistory:Math.max(0,position),label,confirmation:confirmation?{baselineId:confirmation.baseline.id,firstId:confirmation.first.id,confirmationId:confirmation.confirmation.id,deltaPoints:confirmation.delta}:null}
 })
 const evaluated=decisions.filter(d=>d.decision!=="unavailable"&&d.label!==null&&d.label!=="unknown")
 const tp=evaluated.filter(d=>d.decision==="alert"&&d.label==="drop").length,fp=evaluated.filter(d=>d.decision==="alert"&&d.label==="no-drop").length
 const fn=evaluated.filter(d=>d.decision==="no-alert"&&d.label==="drop").length,tn=evaluated.filter(d=>d.decision==="no-alert"&&d.label==="no-drop").length
 const decisionCount=decisions.filter(d=>d.decision!=="unavailable").length
 return {
  version:"alert-pilot-replay-v1",rule:ALERT_REPLAY_RULE,source:input.source,purpose:input.purpose,
  observationsHash:input.observationsHash,labelsHash:input.labelsHash,
  gatePassed:false,thresholdOptimized:false,
  labelIndependence:input.labels?.source==="independent-human"?"declared-separate-identities-not-independently-verified":input.labels?.source??"missing",
  summary:{
   waves:decisions.length,
   measurementCoverage:waves.filter(w=>w.state==="measured").length/waves.length,
   decisionCoverage:decisionCount/decisions.length,
   labelCoverageAmongDecisions:decisionCount?evaluated.length/decisionCount:null,
   alerts:decisions.filter(d=>d.decision==="alert").length,
   noAlerts:decisions.filter(d=>d.decision==="no-alert").length,
   unavailable:decisions.filter(d=>d.decision==="unavailable").length,
   missingOrUnknownLabels:decisions.filter(d=>d.label===null||d.label==="unknown").length,
   labeledButUnavailable:decisions.filter(d=>d.label!==null&&d.label!=="unknown"&&d.decision==="unavailable").length,
   evaluatedLabeledCases:evaluated.length,
  },
  quality:{
   truePositive:evaluated.length?tp:null,falsePositive:evaluated.length?fp:null,
   falseNegative:evaluated.length?fn:null,trueNegative:evaluated.length?tn:null,
   precision:tp+fp?tp/(tp+fp):null,recall:tp+fn?tp/(tp+fn):null,
  },
  decisions,
  limitations:[
   "Offline replay of the existing confirmation rule; not a statistical significance test or production delivery test.",
   "Event label truth and independence require human evidence review; hashes and identity checks do not establish them.",
   "No threshold search or automatic roadmap/admission change. Missing/unknown labels and unavailable decisions are excluded from quality denominators.",
  ],
 }
}
