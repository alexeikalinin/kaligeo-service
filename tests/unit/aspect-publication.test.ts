import {createHash} from "node:crypto"
import {afterEach,expect,it,vi} from "vitest"
import {geoReportJob} from "../fixtures/geo-report"
import {mapHash} from "@/lib/questions/business-map"
import {questionHash} from "@/lib/questions/review"
import {responseMetadata} from "@/lib/ai-clients/response-metadata"
import {aspectSentimentMetrics} from "@/lib/analysis/aspect-sentiment-metrics"
import {publicAspectMetrics,aspectCurrentAnswerSetHash,summarizeAspectAnswers,aspectPublicationNotes} from "@/lib/analysis/aspect-publication"
// Only these synthetic tests replace private authority; production registries stay empty.
const trust=vi.hoisted(()=>({enabled:false,answerSetHash:"",decisionMode:"normal" as "normal"|"wrong-scope"|"old-policy",contexts:[] as unknown[]}))
vi.mock("@/lib/quality/aspect-admission",async importOriginal=>{
 const actual=await importOriginal<typeof import("@/lib/quality/aspect-admission")>()
 return{...actual,trustedAspectApplicability:(context:unknown)=>{
  trust.contexts.push(context)
  const c=context as {aspect:string;answerSetHash:string}
  return trust.enabled&&c.aspect==="delivery"&&(!trust.answerSetHash||trust.answerSetHash===c.answerSetHash)?{language:"ru" as const,businessProfile:"local-service" as const,aspect:"delivery" as const}:actual.trustedAspectApplicability(context)
 },trustedAspectAdmission:(scope:unknown)=>trust.enabled&&(scope as {aspect?:string}|null)?.aspect==="delivery"?{...actual.trustedAspectAdmission(scope),status:"admitted" as const,...(trust.decisionMode==="wrong-scope"?{scope:{language:"en" as const,businessProfile:"b2b-product" as const,aspect:"delivery" as const}}:{}),...(trust.decisionMode==="old-policy"?{publicationPolicyVersion:"obsolete-aspect-policy" as const}:{}),artifactHash:"a".repeat(64),protocolHash:"b".repeat(64)}:actual.trustedAspectAdmission(scope)}
})
afterEach(()=>{trust.enabled=false;trust.answerSetHash="";trust.decisionMode="normal";trust.contexts=[]})
const hash=(v:string)=>createHash("sha256").update(v).digest("hex")
function fixture(){
 const job=geoReportJob();job.generatedQueries[2]="Что известно о компании «Brand»? Укажи источники.";job.analysisSnapshot.questionCards[2].query=job.generatedQueries[2];job.queryResults.filter(row=>row.id.endsWith("2")).forEach(row=>{row.query=job.generatedQueries[2]})
 const createdAt=new Date("2026-11-19T00:00:00Z"),queryResults=job.queryResults.map(row=>({...row,createdAt,response:row.id.endsWith("0")?"Brand доставка быстрая.":"Brand доставка медленная."}))
 const answerProvenance=Object.fromEntries(queryResults.map(row=>[row.id,{version:"answer-measurement-v1",answerId:row.id,jobId:job.id,platform:row.platform,query:row.query,responseHash:hash(row.response),observedAt:createdAt.toISOString(),runKey:"audit",trial:0,requestContract:{panelHash:hash(JSON.stringify([row.query])),surfaces:[{platform:row.platform}]},sourceEvidence:{responseMetadata:responseMetadata({finishReason:"stop"})}}]))
 return{...job,queryResults,analysisSnapshot:{...job.analysisSnapshot,businessMapReview:{state:"approved",hash:mapHash(job.analysisSnapshot.businessMap)},questionReview:{state:"approved" as const,hash:questionHash(job.generatedQueries),notes:"fixture"},answerProvenance}}
}
it("recomputes current private diagnostics and never trusts a saved admission or exposes raw quotes",()=>{
 const job=fixture(),forged={...job,analysisSnapshot:{...job.analysisSnapshot,aspectSentiment:{admission:"admitted",positiveAnswerShare:100,quote:"SECRET_SAVED_QUOTE"}}}
 const result=publicAspectMetrics(forged)
 expect(result.state).toBe("pending")
 expect(result.groups[0].aspects[0]).toMatchObject({positiveAnswers:1,negativeAnswers:1,positiveAnswerShare:{numerator:1,denominator:2,value:null},admission:{status:"pending"}})
 expect(result.groups.every(group=>group.aspects.every(aspect=>aspect.positiveAnswerShare.value===null))).toBe(true)
 for(const quote of ["Brand доставка",job.queryResults[0].query,"SECRET_SAVED_QUOTE","sourceEvidence","targetSpan"])expect(JSON.stringify(result)).not.toContain(quote)
 expect(aspectPublicationNotes(result).join(" ")).toContain("N/A")
})
it("counts answers once rather than sentiment spans and keeps conflicts in the conditional denominator",()=>{
 const job=fixture(),row=job.queryResults[0];row.response="Brand доставка быстрая. Brand доставка быстрая. Brand доставка медленная.";job.analysisSnapshot.answerProvenance[row.id].responseHash=hash(row.response)
 const current=aspectSentimentMetrics(job),rows=current.entries.filter(entry=>entry.platform===row.platform)
 expect(summarizeAspectAnswers(rows,"delivery")).toMatchObject({plannedAnswers:2,positiveAnswers:0,negativeAnswers:1,conflictingAnswers:1,numerator:0,denominator:2})
})
it("binds private applicability to current map, scope/panel and answer set, with admitted values only in test authority",()=>{
 const job=fixture();trust.enabled=true;trust.answerSetHash=aspectCurrentAnswerSetHash(job)
 const result=publicAspectMetrics(job),aspect=result.groups[0].aspects[0]
 expect(aspect.positiveAnswerShare).toMatchObject({numerator:1,denominator:2,value:50,state:"measured"})
 expect(trust.contexts[0]).toEqual({jobId:job.id,businessMapHash:mapHash(job.analysisSnapshot.businessMap),panelHash:aspectSentimentMetrics(job).scopeHash,answerSetHash:trust.answerSetHash,aspect:"delivery"})
 expect(result.groups[0].aspects[1].positiveAnswerShare.value).toBeNull()
 // A new valid answer still needs a new exact private applicability review.
 job.queryResults[0].response="Brand доставка медленная.";job.analysisSnapshot.answerProvenance[job.queryResults[0].id].responseHash=hash(job.queryResults[0].response)
 expect(publicAspectMetrics(job).groups[0].aspects[0].positiveAnswerShare.value).toBeNull()
})
it("does not publish a conditional percentage for missing, ineligible or unknown-context answers",()=>{
 trust.enabled=true
 const missing=fixture();missing.queryResults.splice(0,1);expect(publicAspectMetrics(missing).groups.every(group=>group.aspects.every(aspect=>aspect.positiveAnswerShare.value===null))).toBe(true)
 const stale=fixture();stale.queryResults[0].response+=" changed";expect(publicAspectMetrics(stale).groups[0].aspects[0]).toMatchObject({unavailableAnswers:1,positiveAnswerShare:{value:null}})
 const unknown=fixture(),row=unknown.queryResults[0];row.response="Brand доставка быстрая. Brand якобы лучше.";unknown.analysisSnapshot.answerProvenance[row.id].responseHash=hash(row.response)
 expect(publicAspectMetrics(unknown).groups[0].aspects[0]).toMatchObject({positiveAnswers:0,unknownAnswers:1,positiveAnswerShare:{value:null}})
})
it("keeps target absence and unexpressed aspects separate and does not invent a zero percentage",()=>{
 trust.enabled=true
 const job=fixture();for(const row of job.queryResults){row.response="Other";job.analysisSnapshot.answerProvenance[row.id].responseHash=hash(row.response)}
 const result=publicAspectMetrics(job)
 expect(result.groups[0].aspects[0]).toMatchObject({targetAbsentAnswers:2,positiveAnswerShare:{numerator:0,denominator:0,value:null,state:"not_measured"}})
 const current=aspectSentimentMetrics(fixture())
 expect(summarizeAspectAnswers(current.entries,"support")).toMatchObject({notExpressedAnswers:4,denominator:0})
})
it("normalizes answer loader extras and dates but invalidates current response or provenance changes",()=>{
 const job=fixture(),original=aspectCurrentAnswerSetHash(job)
 expect(aspectCurrentAnswerSetHash({...job,queryResults:[...job.queryResults].reverse().map(row=>({...row,createdAt:row.createdAt.toISOString(),sentiment:"fake"}))})).toBe(original)
 const changed=fixture();changed.analysisSnapshot.answerProvenance[changed.queryResults[0].id].sourceEvidence.responseMetadata=responseMetadata({finishReason:"length"})
 expect(aspectCurrentAnswerSetHash(changed)).not.toBe(original)
 expect(publicAspectMetrics({...job,id:undefined})).toMatchObject({state:"unavailable",groups:[]})
 expect(publicAspectMetrics({...job,status:undefined})).toMatchObject({state:"unavailable",groups:[]})
 const bad=fixture();bad.analysisSnapshot.businessMapReview.hash="stale";expect(publicAspectMetrics(bad).state).toBe("unavailable")
})

it("does not publish when reviewed applicability and admission scope or publication policy disagree",()=>{
 const job=fixture();trust.enabled=true;trust.answerSetHash=aspectCurrentAnswerSetHash(job)
 expect(publicAspectMetrics(job).groups[0].aspects[0].positiveAnswerShare.value).toBe(50)
 for(const mode of ["wrong-scope","old-policy"] as const){
  trust.decisionMode=mode
  const result=publicAspectMetrics(job)
  expect(result.groups.every(group=>group.aspects.every(aspect=>aspect.positiveAnswerShare.value===null))).toBe(true)
  expect(result.groups[0].aspects[0].admission).toEqual({status:"pending",artifactHash:null,protocolHash:null})
  expect(aspectPublicationNotes(result).join(" ")).toContain("N/A")
 }
})
