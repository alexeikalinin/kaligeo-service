import { measurementVersion } from "@/lib/analysis/entity-visibility"
import { mapHash } from "@/lib/questions/business-map"
import { questionHash } from "@/lib/questions/review"
import { coverageScope, readPanelCoverage, applyCoverageOperation } from "@/lib/coverage/journal"
import { beforeEach, describe, expect, it, vi } from "vitest"
const mocks=vi.hoisted(()=>({load:vi.fn(),measure:vi.fn(),baseline:vi.fn(),configured:vi.fn(),enabled:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUniqueOrThrow:mocks.load},measurementObservation:{findMany:mocks.baseline}}}))
vi.mock("@/lib/ai-clients",()=>({AI_CLIENTS:{YANDEXGPT:{isConfigured:mocks.configured},CHATGPT:{isConfigured:mocks.configured},GEMINI:{isConfigured:mocks.configured}}}))
vi.mock("@/lib/analysis/measure-response",()=>({measureResponse:mocks.measure}))
vi.mock("@/lib/analysis/measurement-journal",()=>({journalEnabled:mocks.enabled}))
import { runMonitoringAgent } from "@/lib/agents/monitoring-agent"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
const meta={completionStatus:"normal",truncated:false,resolvedModel:"fixture-model"} as const
function job(){
 const cards=Array.from({length:7},(_,i)=>({query:`q${i}`,decision:"accept",entityId:"shop",audienceId:"buyers",need:"purchase",intent:"choice",measurementIntent:"recommendation" as const,rationale:"seller choice",expectedAnswer:"sellers" as const,evidence:[],critique:"accepted",mentionRule:{metric:"seller",names:["Магазин","Store"],explanation:"Approved seller aliases"}}))
 const map={entities:[{id:"shop",name:"Магазин",aliases:["Store"],kind:"company" as const,attributes:[],sources:[],confidence:"supported" as const}],relationships:[],audiences:[{id:"buyers",name:"Покупатели",needs:["purchase"],entityIds:["shop"],sources:[],confidence:"supported" as const}],geography:[{name:"Минск",confidence:"supported" as const,sources:[]}],scope:[{entityId:"shop",audienceId:"buyers",metric:"seller" as const,rationale:"seller"}],unknowns:[]}
 const approval={businessMap:map,businessMapReview:{state:"approved",hash:mapHash(map)},questionReview:{state:"approved" as const,hash:questionHash(cards.map(c=>c.query)),notes:""}}
 const snapshot={...approval,questionCards:cards as import("@/lib/questions/question-cards").QuestionCard[]}
 const scope=coverageScope(snapshot,cards.map(c=>c.query)),review={reviewerName:"Operator",rationale:"Reviewed actual question scope and geography evidence",humanAttestation:true as const}
 let coverage=applyCoverageOperation(readPanelCoverage(snapshot,scope),{operation:"set-plan",revision:0,groups:[{id:"purchase",entityId:"shop",audienceId:"buyers",metric:"seller",need:"purchase",intent:"recommendation",geographyName:"Минск",minQuestions:1}],...review},scope,"operator")
 for(const card of cards)coverage=applyCoverageOperation(coverage,{operation:"assign-question",revision:coverage.revision,groupId:"purchase",query:card.query,quote:card.query,...review},scope,"operator")
 Object.assign(approval,{panelCoverage:coverage})
 return{id:"job",status:"COMPLETED",companyName:"Магазин",report:{overallScore:95},aiBudgetUsd:5,selectedPlatforms:["CHATGPT"],generatedQueries:cards.map(c=>c.query),analysisSnapshot:{scoreVersion:"entity-frequency-v1",measurementPassport:createMeasurementPassport(["CHATGPT"],cards.map(c=>c.query)),questionCards:cards,entityMeasurementVersion:measurementVersion(map,cards as import("@/lib/questions/question-cards").QuestionCard[]),...approval},queryResults:[]}
}
beforeEach(()=>{vi.resetAllMocks();mocks.enabled.mockReturnValue(true);mocks.configured.mockReturnValue(true);mocks.load.mockResolvedValue(job());mocks.baseline.mockResolvedValue(job().analysisSnapshot.questionCards.map((c,i)=>({...c,platform:"CHATGPT",response:i<2?"Xbox":"Store",sourceEvidence:{responseMetadata:meta}})));mocks.measure.mockResolvedValue({response:"Xbox",evidence:{responseMetadata:meta}})})
describe("journal-based limited panel",()=>{
 it("uses the common executor and a separate stable monitoring run",async()=>{
  const r=await runMonitoringAgent("job","2026-11-20")
  expect(mocks.measure.mock.calls.map(c=>c[2])).toEqual(["q0","q1","q2","q3","q4"])
  expect(mocks.measure.mock.calls[0][4]).toMatch(/^monitor:2026-11-20:/)
  expect(r.panelBaselineRate).toBe(0.6);expect(r.panelCurrentRate).toBe(0)
  expect(r.estimatedCurrentScore).toBeNull();expect(r.alertLevel).toBe("needs_confirmation")
  expect(mocks.baseline.mock.calls[0][0].where.runKey).toBe("audit")
 })
 it("does not turn outage or a rejected quality check into zero visibility",async()=>{
  mocks.measure.mockRejectedValue(new Error("Response not eligible: filtered"))
  const r=await runMonitoringAgent("job")
  expect(r.coverage).toBe(0);expect(r.panelDelta).toBeNull();expect(r.alertLevel).toBe("insufficient_data")
 })
 it("does not compare partial results",async()=>{
  mocks.measure.mockRejectedValueOnce(new Error("timeout"))
  const r=await runMonitoringAgent("job")
  expect(r.coverage).toBe(0.8);expect(r.panelCurrentRate).toBeNull()
 })
 it("keeps unavailable selected platforms in coverage",async()=>{
  const j=job();j.selectedPlatforms.push("GEMINI");j.analysisSnapshot.measurementPassport=createMeasurementPassport(j.selectedPlatforms,j.generatedQueries);mocks.load.mockResolvedValue(j)
  expect((await runMonitoringAgent("job")).coverage).toBe(0.5)
 })
 it("requires a current passport, journal and budget before paid requests",async()=>{
  mocks.enabled.mockReturnValue(false)
  expect((await runMonitoringAgent("job")).alertLevel).toBe("insufficient_data")
  expect(mocks.measure).not.toHaveBeenCalled()
 })
 it("does not use a baseline with unknown quality",async()=>{
  mocks.baseline.mockResolvedValue([{platform:"CHATGPT",query:"q0",response:"Store",sourceEvidence:{}}])
  expect((await runMonitoringAgent("job")).coverage).toBe(0)
  expect(mocks.measure).not.toHaveBeenCalled()
 })
})
it("does not compare a known changed resolved model",async()=>{
 mocks.baseline.mockResolvedValue(job().analysisSnapshot.questionCards.map(c=>({...c,platform:"CHATGPT",response:"Store",sourceEvidence:{responseMetadata:{...meta,resolvedModel:"old"}}})))
 mocks.measure.mockResolvedValue({response:"Store",evidence:{responseMetadata:{...meta,resolvedModel:"new"}}})
 const r=await runMonitoringAgent("job")
 expect(r.coverage).toBe(0);expect(r.panelDelta).toBeNull()
})
it("does not pay for monitoring when the baseline model is unknown",async()=>{
 mocks.baseline.mockResolvedValue(job().analysisSnapshot.questionCards.map(c=>({...c,platform:"CHATGPT",response:"Store",sourceEvidence:{responseMetadata:{completionStatus:"normal",truncated:false}}})))
 expect((await runMonitoringAgent("job")).panelDelta).toBeNull()
 expect(mocks.measure).not.toHaveBeenCalled()
})
it("does not compare an unknown current model with a known baseline",async()=>{
 mocks.measure.mockResolvedValue({response:"Store",evidence:{responseMetadata:{completionStatus:"normal",truncated:false}}})
 const r=await runMonitoringAgent("job")
 expect(r.panelDelta).toBeNull();expect(r.alertLevel).toBe("insufficient_data")
})
it("rejects a baseline mixing reported model IDs across the short panel",async()=>{
 mocks.baseline.mockResolvedValue(job().analysisSnapshot.questionCards.map((c,i)=>({...c,platform:"CHATGPT",response:"Store",sourceEvidence:{responseMetadata:{...meta,resolvedModel:i===0?"other":"fixture-model"}}})))
 expect((await runMonitoringAgent("job")).coverage).toBe(0)
 expect(mocks.measure).not.toHaveBeenCalled()
})

it("ignores extra snapshot cards outside the saved panel and refuses ambiguous or missing current cards before spending",async()=>{
 const j=job()
 j.analysisSnapshot.questionCards.push({...j.analysisSnapshot.questionCards[0],query:"outside"})
 mocks.load.mockResolvedValue(j)
 await runMonitoringAgent("job")
 expect(mocks.measure).not.toHaveBeenCalled()
 mocks.measure.mockClear()
 j.analysisSnapshot.questionCards.push({...j.analysisSnapshot.questionCards[0]})
 expect((await runMonitoringAgent("job")).alertLevel).toBe("insufficient_data")
 expect(mocks.measure).not.toHaveBeenCalled()
})
it("refuses a bounded panel that cannot cover its distinct needs before paid calls",async()=>{
 const j=job();j.analysisSnapshot.questionCards.forEach((card,i)=>{card.need=`need-${i}`})
 mocks.load.mockResolvedValue(j)
 expect((await runMonitoringAgent("job")).alertLevel).toBe("insufficient_data")
 expect(mocks.measure).not.toHaveBeenCalled()
})

it("never pays with a stale business/question approval, missing coverage, revoked assignment, unknown geography or unfinished baseline",async()=>{
 const changes=[
  (j:ReturnType<typeof job>)=>{j.analysisSnapshot.entityMeasurementVersion="stale"},
  (j:ReturnType<typeof job>)=>{j.analysisSnapshot.businessMapReview.hash="stale"},
  (j:ReturnType<typeof job>)=>{j.analysisSnapshot.questionReview.hash="stale"},
  (j:ReturnType<typeof job>)=>{j.status="ANALYZING"},
  (j:ReturnType<typeof job>)=>{delete (j.analysisSnapshot as Record<string,unknown>).panelCoverage},
  (j:ReturnType<typeof job>)=>{const registry=(j.analysisSnapshot as unknown as {panelCoverage:{revocations:{assignmentId:string;eventId:string}[];assignments:{id:string}[]}}).panelCoverage;registry.revocations.push(...registry.assignments.map(a=>({assignmentId:a.id,eventId:"revoke"})))},
  (j:ReturnType<typeof job>)=>{(j.analysisSnapshot.businessMap.geography[0] as {confidence:string}).confidence="uncertain"},
 ]
 for(const change of changes){
  mocks.measure.mockClear();const j=job();change(j);mocks.load.mockResolvedValue(j)
  const result=await runMonitoringAgent("job")
  expect(result.alertLevel).toBe("insufficient_data")
  expect(result.panelDelta).toBeNull()
  expect(mocks.measure).not.toHaveBeenCalled()
 }
})


it("stops a hard provider refusal after one paid attempt without manufacturing missing zeroes",async()=>{
 for(const error of [Object.assign(Error("credit balance is too low"),{status:400}),Object.assign(Error("unauthorized"),{status:401}),Object.assign(Error("forbidden"),{status:403}),Error("insufficient_quota")]){
  mocks.measure.mockReset();mocks.measure.mockRejectedValue(error)
  const result=await runMonitoringAgent("job")
  expect(mocks.measure).toHaveBeenCalledTimes(1)
  expect(result.platformResults[0]).toMatchObject({queriesPlanned:5,queriesChecked:0,failures:5,skipped:4,stoppedReason:expect.any(String),mentionRateNow:null})
  expect(result.coverage).toBe(0);expect(result.panelDelta).toBeNull()
 }
})
it("bounds repeated transport failures and resets the consecutive failure count after success",async()=>{
 mocks.measure.mockRejectedValue(Error("connection timeout"))
 const failed=await runMonitoringAgent("job")
 expect(mocks.measure).toHaveBeenCalledTimes(3)
 expect(failed.platformResults[0]).toMatchObject({failures:5,skipped:2,stoppedReason:"timeout"})
 mocks.measure.mockReset().mockRejectedValueOnce(Error("timeout")).mockRejectedValueOnce(Error("timeout")).mockResolvedValueOnce({response:"Store",evidence:{responseMetadata:meta}}).mockRejectedValueOnce(Error("timeout")).mockRejectedValueOnce(Error("timeout"))
 const interrupted=await runMonitoringAgent("job")
 expect(mocks.measure).toHaveBeenCalledTimes(5)
 expect(interrupted.platformResults[0]).toMatchObject({queriesChecked:1,failures:4,skipped:0})
 expect(interrupted.platformResults[0].stoppedReason).toBeUndefined()
 expect(interrupted.panelDelta).toBeNull()
})
it("does not keep paying for a platform once its reported model makes the comparison invalid",async()=>{
 mocks.measure.mockResolvedValue({response:"Store",evidence:{responseMetadata:{...meta,resolvedModel:"changed"}}})
 const result=await runMonitoringAgent("job")
 expect(mocks.measure).toHaveBeenCalledTimes(1)
 expect(result.platformResults[0]).toMatchObject({queriesChecked:0,failures:5,skipped:4,stoppedReason:"model_identity"})
 expect(result.panelDelta).toBeNull()
})

it("continues the other platform after a hard failure while preserving full planned coverage",async()=>{
 const j=job();j.selectedPlatforms.push("GEMINI");j.analysisSnapshot.measurementPassport=createMeasurementPassport(j.selectedPlatforms,j.generatedQueries)
 mocks.load.mockResolvedValue(j)
 mocks.baseline.mockResolvedValue(j.selectedPlatforms.flatMap(platform=>j.analysisSnapshot.questionCards.map(c=>({...c,platform,response:"Store",sourceEvidence:{responseMetadata:meta}}))))
 mocks.measure.mockImplementation(async(_jobId:string,platform:string)=>{
  if(platform==="CHATGPT")throw Error("credit balance is too low")
  return {response:"Store",evidence:{responseMetadata:meta}}
 })
 const result=await runMonitoringAgent("job")
 expect(mocks.measure.mock.calls.filter(call=>call[1]==="CHATGPT")).toHaveLength(1)
 expect(mocks.measure.mock.calls.filter(call=>call[1]==="GEMINI")).toHaveLength(5)
 expect(result.coverage).toBe(0.5);expect(result.panelDelta).toBeNull()
 expect(result.platformResults[1]).toMatchObject({platform:"GEMINI",queriesChecked:5,failures:0,skipped:0,mentionRateNow:1})
})

it("calculates a fictional subscription midpoint from 15 paired answers",async()=>{
 const sample=job()
 sample.selectedPlatforms=["CHATGPT","GEMINI","YANDEXGPT"]
 sample.analysisSnapshot.measurementPassport=createMeasurementPassport(sample.selectedPlatforms,sample.generatedQueries)
 mocks.load.mockResolvedValue(sample)
 mocks.baseline.mockResolvedValue(sample.selectedPlatforms.flatMap(platform=>sample.generatedQueries.map((query,i)=>({
  query,platform,response:i===0?"Store":"Другой продавец",sourceEvidence:{responseMetadata:meta}
 }))))
 mocks.measure.mockImplementation(async (_id, _platform, query)=>({response:["q0","q1"].includes(query)?"Store":"Другой продавец",evidence:{responseMetadata:meta}}))
 const result=await runMonitoringAgent("job","synthetic-month-1")
 expect(mocks.measure).toHaveBeenCalledTimes(15)
 expect(result.coverage).toBe(1)
 expect(result.panelBaselineRate).toBeCloseTo(3/15)
 expect(result.panelCurrentRate).toBeCloseTo(6/15)
 expect(result.panelDelta).toBeCloseTo(0.20)
 expect(result.estimatedCurrentScore).toBeNull()
})
