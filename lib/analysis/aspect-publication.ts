import {createHash} from "node:crypto"
import {aspectSentimentMetrics,type AspectSentimentMetrics} from "./aspect-sentiment-metrics"
import {ASPECT_SENTIMENT_VERSION,ASPECT_PUBLICATION_POLICY_VERSION,aspectAnswerState,type Aspect} from "./aspect-sentiment"
import type {CurrentAnswerRow} from "./current-answer-evidence"
import {mapHash,validateBusinessMap} from "../questions/business-map"
import {aspectAdmissionArtifactHash,trustedAspectApplicability,trustedAspectAdmission} from "../quality/aspect-admission"

const aspects=["delivery","support","price","reliability"] as const
export interface AspectPublicationJob {id?:string;status?:string;analysisSnapshot:unknown;generatedQueries?:unknown;selectedPlatforms?:string[];competitors?:string[];queryResults?:CurrentAnswerRow[]}
type Entry=AspectSentimentMetrics["entries"][number]
const sameGroup=(a:Pick<Entry,"platform"|"entityId"|"audienceId"|"metric">,b:Pick<Entry,"platform"|"entityId"|"audienceId"|"metric">)=>a.platform===b.platform&&a.entityId===b.entityId&&a.audienceId===b.audienceId&&a.metric===b.metric

/** Pure answer-level accounting. It accepts diagnostics, not admission or saved counters. */
export function summarizeAspectAnswers(entries:readonly Entry[],aspect:Aspect){
 const counts={plannedAnswers:entries.length,eligibleAnswers:0,positiveAnswers:0,negativeAnswers:0,conflictingAnswers:0,unknownAnswers:0,notExpressedAnswers:0,targetAbsentAnswers:0,unavailableAnswers:0}
 for(const row of entries){
  const diagnostic=row.diagnostic
  if(!diagnostic){counts.unavailableAnswers++;continue}
  counts.eligibleAnswers++
  const state=aspectAnswerState(diagnostic,aspect)
  if(state==="target_absent")counts.targetAbsentAnswers++
  else if(state==="unknown")counts.unknownAnswers++
  else if(state==="conflicting")counts.conflictingAnswers++
  else if(state==="positive")counts.positiveAnswers++
  else if(state==="negative")counts.negativeAnswers++
  else counts.notExpressedAnswers++
 }
 return{...counts,numerator:counts.positiveAnswers,denominator:counts.positiveAnswers+counts.negativeAnswers+counts.conflictingAnswers}
}

/** Loader extras do not change identity; exact current answer/provenance changes do. */
export function aspectCurrentAnswerSetHash(job:AspectPublicationJob){
 if((job.queryResults?.length??0)>4000)throw Error("Bounded aspect answer set required")
 const queries=Array.isArray(job.generatedQueries)?job.generatedQueries:[]
 const provenance=(job.analysisSnapshot as {answerProvenance?:Record<string,unknown>}|null)?.answerProvenance
 const rows=(job.queryResults??[]).filter(row=>queries.includes(row.query)&&job.selectedPlatforms?.includes(row.platform)).map(row=>({
  id:row.id,platform:row.platform,query:row.query,responseHash:createHash("sha256").update(row.response).digest("hex"),
  createdAt:row.createdAt?new Date(row.createdAt).toISOString():null,
  provenanceHash:aspectAdmissionArtifactHash(provenance?.[row.id]??null),
 })).sort((a,b)=>a.id.localeCompare(b.id)||a.platform.localeCompare(b.platform)||a.query.localeCompare(b.query)||a.responseHash.localeCompare(b.responseHash))
 return aspectAdmissionArtifactHash({version:"aspect-current-answer-set-v1",rows})
}

/** Public path has no caller-owned trust or saved-metrics argument. Recompute now. */
export function publicAspectMetrics(job:AspectPublicationJob){
 const unavailable=()=>({version:"aspect-publication-v1" as const,rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,state:"unavailable" as const,scopeHash:null,answerSetHash:null,groups:[] as AspectPublicationGroup[]})
 try{
  if(job.status!=="COMPLETED"||!job.id||!Array.isArray(job.selectedPlatforms)||!Array.isArray(job.generatedQueries))return unavailable()
  const current=aspectSentimentMetrics({...job,id:job.id,generatedQueries:job.generatedQueries,selectedPlatforms:job.selectedPlatforms,queryResults:job.queryResults??[]})
  if(!current.scopeHash)return unavailable()
  const businessMapHash=mapHash(validateBusinessMap((job.analysisSnapshot as {businessMap?:unknown})?.businessMap))
  const answerSetHash=aspectCurrentAnswerSetHash(job)
  const authority=aspects.map(aspect=>{
   const context={jobId:job.id!,businessMapHash,panelHash:current.scopeHash!,answerSetHash,aspect}
   const scope=trustedAspectApplicability(context),decision=trustedAspectAdmission(scope??undefined)
   const admitted=!!scope&&scope.aspect===aspect&&decision.status==="admitted"&&decision.rulesVersion===ASPECT_SENTIMENT_VERSION&&decision.publicationPolicyVersion===ASPECT_PUBLICATION_POLICY_VERSION&&!!decision.artifactHash&&!!decision.protocolHash&&aspectAdmissionArtifactHash(scope)===aspectAdmissionArtifactHash(decision.scope)
   return{aspect,admitted,artifactHash:admitted?decision.artifactHash:null,protocolHash:admitted?decision.protocolHash:null}
  })
  const groups=current.groups.map(group=>{
   const rows=current.entries.filter(row=>sameGroup(row,group))
   return{platform:group.platform,entityId:group.entityId,audienceId:group.audienceId,metric:group.metric,aspects:aspects.map(aspect=>{
    const counts=summarizeAspectAnswers(rows,aspect),admission=authority.find(row=>row.aspect===aspect)!
    const complete=current.state==="diagnostic"&&counts.plannedAnswers>0&&counts.eligibleAnswers===counts.plannedAnswers&&counts.unavailableAnswers===0&&counts.unknownAnswers===0
    const value=admission.admitted&&complete&&counts.denominator>0?100*counts.numerator/counts.denominator:null
    return{aspect,...counts,positiveAnswerShare:{numerator:counts.numerator,denominator:counts.denominator,value,unit:"percent" as const,state:value!==null?"measured" as const:!admission.admitted?"not_admitted" as const:!complete?"partial" as const:"not_measured" as const},admission:{status:admission.admitted?"admitted" as const:"pending" as const,artifactHash:admission.artifactHash,protocolHash:admission.protocolHash}}
   })}
  })
  return{version:"aspect-publication-v1" as const,rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,state:current.state==="partial"?"partial" as const:groups.some(group=>group.aspects.some(aspect=>aspect.positiveAnswerShare.value!==null))?"admitted" as const:"pending" as const,scopeHash:current.scopeHash,answerSetHash,groups}
 }catch{return unavailable()}
}
export interface AspectPublicationGroup {platform:string;entityId:string;audienceId:string;metric:string;aspects:{aspect:Aspect;plannedAnswers:number;eligibleAnswers:number;positiveAnswers:number;negativeAnswers:number;conflictingAnswers:number;unknownAnswers:number;notExpressedAnswers:number;targetAbsentAnswers:number;unavailableAnswers:number;numerator:number;denominator:number;positiveAnswerShare:{numerator:number;denominator:number;value:number|null;unit:"percent";state:"measured"|"not_admitted"|"partial"|"not_measured"};admission:{status:"admitted"|"pending";artifactHash:string|null;protocolHash:string|null}}[]}
export type AspectPublication=ReturnType<typeof publicAspectMetrics>
export function aspectPublicationNotes(projection:AspectPublication){
 if(!projection.groups.length)return["Тональность по аспектам: N/A — актуальная утверждённая панель и происхождение ответов не подтверждены."]
 const measured=projection.groups.flatMap(group=>group.aspects.filter(aspect=>aspect.positiveAnswerShare.value!==null).map(aspect=>`${group.platform}/${group.entityId}/${group.audienceId}/${group.metric}/${aspect.aspect}: условная доля ответов только с положительной оценкой ${Math.round(aspect.positiveAnswerShare.value!)}% (${aspect.numerator}/${aspect.denominator}); конфликтующие ${aspect.conflictingAnswers}, unknown ${aspect.unknownAnswers}, не выражено ${aspect.notExpressedAnswers}, цель отсутствует ${aspect.targetAbsentAnswers}, недоступно ${aspect.unavailableAnswers}.`))
 return["Аспектные оценки относятся к текстам AI-ответов, не к качеству бизнеса или удовлетворённости клиентов. Знаменатель условной доли — ответы с positive, negative либо conflicting; в числителе только positive. Общего sentiment score нет.",...measured,...(projection.groups.some(group=>group.aspects.some(aspect=>aspect.positiveAnswerShare.value===null))?["Аспекты без актуального независимого допуска, полной пригодной панели или с unknown-контекстом: N/A. Диагностические счётчики не доказывают качество модели."]:[])]
}
