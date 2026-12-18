import {createHash} from "node:crypto"
import {describe,expect,it} from "vitest"
import {geoReportJob} from "../fixtures/geo-report"
import {responseMetadata} from "@/lib/ai-clients/response-metadata"
import {calculateRecommendationMetrics,readRecommendationMetrics,recommendationNotes} from "@/lib/analysis/recommendation-metrics"
import {recommendationReadContext} from "@/lib/report/recommendation-context"
import {buildGeoReportPayload} from "@/lib/report/geo-payload"
import {mapHash} from "@/lib/questions/business-map"
import {questionHash} from "@/lib/questions/review"
const hash=(text:string)=>createHash("sha256").update(text).digest("hex")
function fixture(){
 const job=geoReportJob()
 job.generatedQueries[2]="Что известно о компании «Brand»? Укажи источники."
 job.analysisSnapshot.questionCards[2].query=job.generatedQueries[2]
 job.analysisSnapshot.questionCards.slice(0,2).forEach(card=>{card.measurementIntent="recommendation"})
 const createdAt=new Date("2026-11-19T00:00:00Z")
 const queryResults=job.queryResults.map(row=>({...row,query:row.id.endsWith("2")?job.generatedQueries[2]:row.query,createdAt:createdAt as Date|undefined,response:"Рекомендуем Brand."}))
 const answerProvenance=Object.fromEntries(queryResults.map(row=>[row.id,{version:"answer-measurement-v1",answerId:row.id,jobId:job.id,platform:row.platform,query:row.query,responseHash:hash(row.response),observedAt:createdAt.toISOString(),runKey:"audit",trial:0,requestContract:{panelHash:hash(JSON.stringify([row.query])),surfaces:[{platform:row.platform}]},sourceEvidence:{responseMetadata:responseMetadata({finishReason:"stop"})}}]))
 const quality=queryResults.map(row=>({platform:row.platform,query:row.query,usable:true}))
 const recommendationMetrics=calculateRecommendationMetrics(queryResults,job.analysisSnapshot.questionCards,job.selectedPlatforms,quality)
 return {...job,queryResults,analysisSnapshot:{...job.analysisSnapshot,businessMapReview:{state:"approved",hash:mapHash(job.analysisSnapshot.businessMap)},questionReview:{state:"approved" as const,hash:questionHash(job.generatedQueries),notes:"Synthetic integration fixture"},answerProvenance,recommendationMetrics}}
}
function metrics(job:ReturnType<typeof fixture>){return readRecommendationMetrics(job.analysisSnapshot.recommendationMetrics,recommendationReadContext(job))}
describe("public recommendation context",()=>{
 it("derives only approved targets and current evidence while ignoring forged saved admission and counters",()=>{
  const job=fixture(),saved=job.analysisSnapshot.recommendationMetrics
  saved.validation="admitted";saved.admission.status="admitted";saved.admission.artifactHash=hash("forged")
  saved.platforms[0].recommended=999;saved.platforms[0].recommendationRate=999
  const context=recommendationReadContext(job)!
  expect(context.applicability).toEqual({jobId:job.id,businessMapHash:mapHash(job.analysisSnapshot.businessMap)})
  expect(context.quality.every(q=>q.usable)).toBe(true)
  const fresh=metrics(job)!
  expect(fresh).toMatchObject({validation:"experimental",admission:{status:"pending"},panelQuestions:2})
  expect(fresh.platforms[0]).toMatchObject({recommended:2,recommendationRate:100})
  expect(buildGeoReportPayload(job).evidence.recommendation).toEqual(fresh)
  expect(recommendationNotes(job.analysisSnapshot,context)[0]).toContain("Экспериментальная")
 })
 it("rejects stale map/question approvals and edited or unapproved question cards",()=>{
  for(const mutate of [
   (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.businessMapReview.hash=hash("stale")},
   (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.questionReview.hash=hash("stale")},
   (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.questionCards[0].decision="reject"},
   (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.questionCards[0].mentionRule.names=["Unapproved"]},
  ]){
   const job=fixture();mutate(job)
   expect(recommendationReadContext(job)).toBeUndefined()
   expect(buildGeoReportPayload(job).evidence.recommendation).toBeNull()
  }
 })
 it("makes missing/stale createdAt and changed current response evidence unavailable",()=>{
  for(const mutate of [
   (job:ReturnType<typeof fixture>)=>{job.queryResults[0].createdAt=undefined},
   (job:ReturnType<typeof fixture>)=>{job.queryResults[0].createdAt=new Date("2026-11-20T00:00:00Z")},
   (job:ReturnType<typeof fixture>)=>{job.queryResults[0].response+=" changed"},
   (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.answerProvenance[job.queryResults[0].id].jobId="other-job"},
  ]){
   const job=fixture();mutate(job)
   const fresh=metrics(job)!
   expect(fresh.platforms.find(p=>p.platform===job.queryResults[0].platform)).toMatchObject({recommendationRate:null,unknown:1})
   expect(recommendationNotes(job.analysisSnapshot,recommendationReadContext(job)).join(" ")).toContain("N/A")
  }
 })
 it("does not select a convenient duplicate answer or count ineligible provider responses",()=>{
  const duplicate=fixture();duplicate.queryResults.push({...duplicate.queryResults[0],id:"duplicate-id"})
  expect(metrics(duplicate)!.platforms.find(p=>p.platform===duplicate.queryResults[0].platform)?.recommendationRate).toBeNull()
  const sameId=fixture();sameId.queryResults.push({...sameId.queryResults[0]})
  expect(recommendationReadContext(sameId)).toBeUndefined()
  expect(buildGeoReportPayload(sameId).evidence.recommendation).toBeNull()
  const truncated=fixture()
  truncated.analysisSnapshot.answerProvenance[truncated.queryResults[0].id].sourceEvidence.responseMetadata=responseMetadata({finishReason:"length"})
  expect(metrics(truncated)!.platforms.find(p=>p.platform===truncated.queryResults[0].platform)?.recommendationRate).toBeNull()
 })
})
