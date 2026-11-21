import { createHash } from "node:crypto"
import { compatibleMeasurements, measurementOrigin } from "../analysis/measurement-compatibility"
import type { ImplementationTask } from "./journal"
import type { TechnicalSiteAudit } from "../analysis/technical-site-audit"
import type { CitationMetrics } from "../analysis/citation-metrics"
interface Job {
 id:string;clientId:string|null;clientEmail:string;websiteUrl:string;market:string;status:string;generatedQueries:unknown;selectedPlatforms:string[];analysisSnapshot:unknown;
 report:{visibilityScores:unknown}|null;queryResults:{platform:string;createdAt:Date}[]
}
export function implementationBaselineFingerprint(job:Job){
 const s=job.analysisSnapshot as {entityMeasurementVersion?:string;methodologyVersion?:string;measurementPassport?:{hash?:string};citationMetrics?:unknown;modelIdentity?:unknown}|null
 return createHash("sha256").update(JSON.stringify({queries:job.generatedQueries,platforms:job.selectedPlatforms,entity:s?.entityMeasurementVersion,method:s?.methodologyVersion,passport:s?.measurementPassport?.hash,citations:s?.citationMetrics,modelIdentity:s?.modelIdentity,scores:job.report?.visibilityScores})).digest("hex")
}
export function assessImplementation(task:ImplementationTask,baseline:Job,follow:Job,now=new Date()){
 if(!task.implementedAt)throw new Error("Task has not been implemented")
 if(baseline.clientId!==follow.clientId||baseline.clientEmail!==follow.clientEmail||baseline.websiteUrl!==follow.websiteUrl||baseline.market!==follow.market)throw new Error("Follow-up ownership or scope mismatch")
 if(follow.status!=="COMPLETED")throw new Error("Follow-up is incomplete")
 const time=Date.parse(task.implementedAt)
 let before:number|string|null=null,after:number|string|null=null
 if(task.expectedMetric==="technicalRecheck"){
  const audit=(follow.analysisSnapshot as {technicalAudit?:TechnicalSiteAudit}|null)?.technicalAudit
  const page=audit?.version==="technical-site-v1"?audit.pages.find(p=>p.url===task.url&&Date.parse(p.checkedAt)>time):null
  const finding=page?.findings.find(f=>f.id===task.evidence.findingId)
  if(!finding||!["pass","fail"].includes(finding.status))throw new Error("No definitive technical recheck after implementation")
  before="fail";after=finding.status
 }else{
  if(!task.baselineFingerprint||task.baselineFingerprint!==implementationBaselineFingerprint(baseline))throw new Error("Original baseline was changed; verification unavailable")
  if(!compatibleMeasurements(baseline,follow)||measurementOrigin(baseline.id,baseline.analysisSnapshot)===measurementOrigin(follow.id,follow.analysisSnapshot))throw new Error("Follow-up measurements are not comparable or reuse the baseline")
  const answers=follow.queryResults.filter(r=>r.platform===task.platform)
  if(!answers.length||answers.some(r=>r.createdAt.getTime()<=time))throw new Error("Follow-up answers must be collected after implementation")
  if(task.expectedMetric==="mentionRate"){
   const rate=(job:Job)=>{
    const score=(job.report?.visibilityScores as Record<string,{mentionCount:number;totalQueries:number}>|null)?.[task.platform]
    return score&&Number.isFinite(score.totalQueries)&&Number.isFinite(score.mentionCount)&&score.totalQueries>0&&score.mentionCount>=0&&score.mentionCount<=score.totalQueries?100*score.mentionCount/score.totalQueries:null
   }
   before=rate(baseline);after=rate(follow)
  }else{
   const rate=(job:Job)=>{
    const metric=(job.analysisSnapshot as {citationMetrics?:CitationMetrics}|null)?.citationMetrics
    return metric?.version==="citation-metrics-v1"?metric.platforms.find(p=>p.platform===task.platform)?.ownedCitationRate??null:null
   }
   before=rate(baseline);after=rate(follow)
  }
  if(before===null||after===null)throw new Error("Comparable metric values unavailable")
 }
 return {followUpId:follow.id,checkedAt:now.toISOString(),before,after,delta:typeof before==="number"&&typeof after==="number"?after-before:null,
  conclusion:task.expectedMetric==="technicalRecheck"?"Повторная техническая проверка; изменение AI-видимости не установлено.":"Наблюдаемое изменение на сопоставимой панели. Причинный эффект этой правки не доказан."}
}
