import { prisma } from "../prisma"
import { fetchPublicPage } from "../analysis/public-page-fetch"
import { mapHash, validateBusinessMap } from "../questions/business-map"
import { applyFactOperation, captureFactSource, readFactualAudit, type FactAnswer, type FactOperation, type FactualAudit } from "./journal"
import { factualMetricsForSnapshot, factualReadState, factsNotes } from "../analysis/fact-metrics"
export class FactConflict extends Error {}
export const factualAuditEnabled=()=>process.env.FACTUAL_AUDIT_ENABLED==="true"
function httpLinks(value:unknown,origin:"provider_citation"|"text_url"):FactAnswer["links"]{
 return Array.isArray(value)?value.flatMap(raw=>{try{if(typeof raw!=="string"||!["http:","https:"].includes(new URL(raw).protocol))return[];return[{url:raw,origin}]}catch{return[]}}):[]
}
export async function loadFactAnswer(jobId:string,kind:FactAnswer["kind"],id:string):Promise<FactAnswer>{
 if(kind==="query-result"){
  const answer=await prisma.queryResult.findFirst({where:{id,jobId}})
  if(!answer?.response?.trim())throw Error("Saved answer not found in this audit")
  return{kind,id:answer.id,response:answer.response,platform:answer.platform,query:answer.query,recordedAt:answer.createdAt,timeBasis:"projection-recorded-time",runKey:"audit",trial:0,links:httpLinks(answer.sources,"text_url")}
 }
 const answer=await prisma.measurementObservation.findFirst({where:{id,jobId,status:"COMPLETED"}})
 if(!answer?.response?.trim()||!answer.observedAt)throw Error("Completed timestamped observation not found in this audit")
 const evidence=answer.sourceEvidence as {links?:{url?:unknown;origin?:unknown}[]}|null
 const links=Array.isArray(evidence?.links)?evidence.links.flatMap(l=>l&&["provider_citation","text_url"].includes(String(l.origin))?httpLinks([l.url],l.origin as "provider_citation"|"text_url"):[]):[]
 return{kind,id:answer.id,response:answer.response,platform:answer.platform,query:answer.query,recordedAt:answer.observedAt,timeBasis:"observation-time",runKey:answer.runKey,trial:answer.trial,links}
}
export async function applyFactualAudit(job:{id:string;status:string;analysisSnapshot:unknown},input:FactOperation,actor:string){
 if(job.status!=="COMPLETED")throw new FactConflict("Wait for the completed audit")
 const snapshot=job.analysisSnapshot as {businessMap?:unknown;businessMapReview?:{state?:string;hash?:string}}|null
 const map=validateBusinessMap(snapshot?.businessMap),hash=mapHash(map)
 if(snapshot?.businessMapReview?.state!=="approved"||snapshot.businessMapReview.hash!==hash)throw new FactConflict("Business map requires current approval")
 const audit=readFactualAudit(snapshot,hash)
 if(audit.revision!==input.revision)throw new FactConflict("Factual audit changed; reload the current revision")
 if(audit.businessMapHash!==hash)throw new FactConflict("Approved business scope changed; retain this registry and create a new audit")
 const now=new Date()
 let source:FactualAudit["sources"][number]|undefined,answer:FactAnswer|undefined
 if(input.operation==="capture-source"){
  try{source=captureFactSource(await fetchPublicPage(input.url,100000),input.url,now)}catch{throw Error("Source capture failed: verify public access, HTTP status and text/HTML content")}
 }else if(input.operation==="register-claim")answer=await loadFactAnswer(job.id,input.answerKind,input.answerId)
 else if(input.operation==="review-claim"||input.operation==="review-source-support"){
  const claim=audit.claims.find(c=>c.id===input.claimId)
  if(!claim)throw Error("Claim not found")
  answer=await loadFactAnswer(job.id,claim.answer.kind,claim.answer.id)
 }
 const next=applyFactOperation(audit,input,{actor,map,source,answer,now})
 const saved=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{factualAudit}',${JSON.stringify(next)}::jsonb) WHERE id=${job.id} AND status='COMPLETED' AND COALESCE(("analysisSnapshot"->'factualAudit'->>'revision')::integer,0)=${audit.revision} AND "analysisSnapshot"->'businessMap'=${JSON.stringify(snapshot.businessMap)}::jsonb AND "analysisSnapshot"->'businessMapReview'->>'state'='approved' AND "analysisSnapshot"->'businessMapReview'->>'hash'=${hash}`
 if(saved!==1)throw new FactConflict("Factual audit or business approval changed while saving; reload")
 return readCurrentFactualAudit({id:job.id,analysisSnapshot:{...(job.analysisSnapshot as object),factualAudit:next}})
}

/** Re-read every referenced answer in this job; deleted or changed evidence makes public metrics N/A. */
export async function readCurrentFactualAudit(job:{id:string;analysisSnapshot:unknown}){
 const scope=factualReadState(job.analysisSnapshot)
 if(!scope.audit||!["unverified-answers","verified"].includes(scope.status))return{audit:scope.audit,metrics:null,readStatus:scope.status,notes:factsNotes(job.analysisSnapshot)}
 const references=[...new Map(scope.audit.claims.map(c=>[`${c.answer.kind}:${c.answer.id}`,c.answer])).values()]
 const answers=(await Promise.all(references.map(async reference=>{try{return await loadFactAnswer(job.id,reference.kind,reference.id)}catch{return null}}))).filter((a):a is FactAnswer=>a!==null)
 return{audit:scope.audit,metrics:factualMetricsForSnapshot(job.analysisSnapshot,answers),readStatus:factualReadState(job.analysisSnapshot,answers).status,notes:factsNotes(job.analysisSnapshot,answers)}
}

/** Safe public projection for report routes: no source texts, review rationale, actor or admin events. */
export async function factualReportContext(jobId:string,snapshot:unknown){
 const result=await readCurrentFactualAudit({id:jobId,analysisSnapshot:snapshot})
 return{metrics:result.metrics,notes:result.notes}
}
