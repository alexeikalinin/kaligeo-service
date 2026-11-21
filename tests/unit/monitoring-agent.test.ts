import { beforeEach, describe, expect, it, vi } from "vitest"
const mocks=vi.hoisted(()=>({load:vi.fn(),measure:vi.fn(),baseline:vi.fn(),configured:vi.fn(),enabled:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUniqueOrThrow:mocks.load},measurementObservation:{findMany:mocks.baseline}}}))
vi.mock("@/lib/ai-clients",()=>({AI_CLIENTS:{CHATGPT:{isConfigured:mocks.configured}}}))
vi.mock("@/lib/analysis/measure-response",()=>({measureResponse:mocks.measure}))
vi.mock("@/lib/analysis/measurement-journal",()=>({journalEnabled:mocks.enabled}))
import { runMonitoringAgent } from "@/lib/agents/monitoring-agent"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
const meta={completionStatus:"normal",truncated:false,resolvedModel:"fixture-model"} as const
function job(){
 const cards=Array.from({length:7},(_,i)=>({query:`q${i}`,decision:"accept",entityId:"shop",audienceId:"buyers",intent:"choice",mentionRule:{metric:"seller",names:["Магазин","Store"]}}))
 return{id:"job",companyName:"Магазин",report:{overallScore:95},aiBudgetUsd:5,selectedPlatforms:["CHATGPT"],generatedQueries:cards.map(c=>c.query),analysisSnapshot:{scoreVersion:"entity-frequency-v1",measurementPassport:createMeasurementPassport(["CHATGPT"],cards.map(c=>c.query)),questionCards:cards},queryResults:[]}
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
