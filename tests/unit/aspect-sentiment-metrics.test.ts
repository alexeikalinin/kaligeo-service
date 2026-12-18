import {createElement} from "react"
import {describe,it,expect} from "vitest"
import {createHash} from "node:crypto"
import {renderToStaticMarkup} from "react-dom/server"
import {geoReportJob} from "../fixtures/geo-report"
import {aspectSentimentMetrics} from "@/lib/analysis/aspect-sentiment-metrics"
import {currentAnswerEligibility} from "@/lib/analysis/current-answer-evidence"
import {mapHash} from "@/lib/questions/business-map"
import {questionHash} from "@/lib/questions/review"
import {responseMetadata} from "@/lib/ai-clients/response-metadata"
import {AspectSentimentPanel} from "@/components/admin/AspectSentimentPanel"
const hash=(v:string)=>createHash("sha256").update(v).digest("hex")
function fixture(){
 const job=geoReportJob();job.generatedQueries[2]="Что известно о компании «Brand»? Укажи источники.";job.analysisSnapshot.questionCards[2].query=job.generatedQueries[2];job.queryResults.filter(row=>row.id.endsWith("2")).forEach(row=>{row.query=job.generatedQueries[2]});const createdAt=new Date("2026-11-19T00:00:00Z")
 const queryResults=job.queryResults.map(row=>({...row,createdAt,response:row.id.endsWith("0")?"Brand доставка быстрая. Brand доставка медленная.":"Other"}))
 const answerProvenance=Object.fromEntries(queryResults.map(row=>[row.id,{version:"answer-measurement-v1",answerId:row.id,jobId:job.id,platform:row.platform,query:row.query,responseHash:hash(row.response),observedAt:createdAt.toISOString(),runKey:"audit",trial:0,requestContract:{panelHash:hash(JSON.stringify([row.query])),surfaces:[{platform:row.platform}]},sourceEvidence:{responseMetadata:responseMetadata({finishReason:"stop"})}}]))
 return{...job,queryResults,analysisSnapshot:{...job.analysisSnapshot,businessMapReview:{state:"approved",hash:mapHash(job.analysisSnapshot.businessMap)},questionReview:{state:"approved" as const,hash:questionHash(job.generatedQueries),notes:"fixture"},answerProvenance}}
}
describe("private aspect aggregation",()=>{
 it("binds discovery panel and preserves conflict/absence with no public score",()=>{const result=aspectSentimentMetrics(fixture());expect(result.state).toBe("diagnostic");expect(result.entries).toHaveLength(4);expect(result.entries.some(e=>e.metric==="recognition")).toBe(false);expect(result.groups[0].targetAbsent).toBe(1);expect(result.groups[0].aspects[0]).toMatchObject({positiveSpans:1,negativeSpans:1,conflictingAnswers:1,value:null});expect(result.publicMetric).toBeNull()})
 it("fails closed for current text/date/provenance drift",()=>{const job=fixture();const row=job.queryResults[0];expect(currentAnswerEligibility(job.id,row,job.analysisSnapshot).usable).toBe(true);expect(currentAnswerEligibility(job.id,{...row,createdAt:undefined},job.analysisSnapshot).usable).toBe(false);row.response+=" drift";expect(aspectSentimentMetrics(job).entries[0].state).toBe("unavailable")})
 it("rejects duplicate identities and invalid approval",()=>{const job=fixture();job.queryResults[1].id=job.queryResults[0].id;expect(aspectSentimentMetrics(job).state).toBe("unavailable");const other=fixture();other.analysisSnapshot.businessMapReview.hash="stale";expect(aspectSentimentMetrics(other).state).toBe("unavailable")})
 it("rejects truncated answer and preserves unsupported context",()=>{const job=fixture(),row=job.queryResults[0];job.analysisSnapshot.answerProvenance[row.id].sourceEvidence.responseMetadata=responseMetadata({finishReason:"length"});expect(aspectSentimentMetrics(job).entries[0].state).toBe("unavailable")})
 it("does not let normal status override contradictory or unconfirmed terminal evidence",()=>{
  for(const contradiction of [{truncated:true},{truncated:null},{refusal:true},{filterReason:"content_filter"}]){
   const job=fixture(),row=job.queryResults[0],provenance=job.analysisSnapshot.answerProvenance[row.id]
   Object.assign(provenance.sourceEvidence.responseMetadata,contradiction)
   expect(provenance.sourceEvidence.responseMetadata.completionStatus).toBe("normal")
   expect(currentAnswerEligibility(job.id,row,job.analysisSnapshot)).toMatchObject({usable:false,reason:"response-ineligible"})
   expect(aspectSentimentMetrics(job).entries[0].state).toBe("unavailable")
  }
 })
 it("renders private evidence and explicit N/A without score claims",()=>{const html=renderToStaticMarkup(createElement(AspectSentimentPanel,{data:aspectSentimentMetrics(fixture())}));expect(html).toContain("N/A");expect(html).toContain("Brand доставка быстрая");expect(html).toContain("Публичная оценка")})
})
