import { beforeEach, expect, it, vi } from "vitest"
import type { QuestionCard } from "@/lib/questions/question-cards"
const mocks=vi.hoisted(()=>({load:vi.fn(),rows:vi.fn(),update:vi.fn(),execute:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUniqueOrThrow:mocks.load,update:mocks.update},measurementObservation:{findMany:mocks.rows}}}))
vi.mock("@/trigger/steps/execute-queries",()=>({executeQueriesOnPlatform:mocks.execute}))
vi.mock("@/lib/analysis/measurement-journal",()=>({journalEnabled:()=>true}))
import { prepareRepeatPanel, runNextRepeatWave } from "@/lib/analysis/repeat-runner"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import { createRepeatPlan } from "@/lib/analysis/repeat-panel"
const cards=[{query:"q",decision:"accept",entityId:"e",audienceId:"a",intent:"buy",mentionRule:{metric:"company",names:["Brand"]}}] as QuestionCard[]
const passport=createMeasurementPassport(["CHATGPT"],["q"])
const plan=createRepeatPlan(cards,["CHATGPT"],passport.hash,"2026-11-19T00:00:00Z",3,24)
const job={id:"j",status:"COMPLETED",selectedPlatforms:["CHATGPT"],generatedQueries:["q"],analysisSnapshot:{measurementPassport:passport,questionCards:cards,repeatPlan:plan},completedAt:new Date(plan.anchorAt),aiBudgetUsd:20,companyName:"Brand",websiteUrl:"https://brand.test",competitors:[]}
const baseline={platform:"CHATGPT",query:"q",trial:0,status:"COMPLETED",response:"Brand",observedAt:new Date(plan.anchorAt),sourceEvidence:{responseMetadata:{truncated:false,resolvedModel:"fixture-model"}}}
beforeEach(()=>{vi.clearAllMocks();mocks.load.mockResolvedValue(job);mocks.rows.mockResolvedValue([baseline])})
it("does not pay for a wave before its time window",async()=>{
 const r=await runNextRepeatWave("j",new Date("2026-11-19T12:00:00Z"))
 expect(r.trial).toBeNull();expect(mocks.execute).not.toHaveBeenCalled()
})
it("runs the next due trial with projection disabled",async()=>{
 await runNextRepeatWave("j",new Date("2026-11-20T01:00:00Z"))
 expect(mocks.execute).toHaveBeenCalledWith("j",["q"],"CHATGPT","Brand","https://brand.test",[],{trial:1,project:false})
})
it("requires explicit budget before preparation",async()=>{
 mocks.load.mockResolvedValue({...job,aiBudgetUsd:null})
 await expect(prepareRepeatPanel("j")).rejects.toThrow("budget")
 expect(mocks.execute).not.toHaveBeenCalled()
})
it("rejects a modified approved panel before any paid calls",async()=>{
 mocks.load.mockResolvedValue({...job,analysisSnapshot:{...job.analysisSnapshot,questionCards:[{...cards[0],mentionRule:{...cards[0].mentionRule,names:["Different"]}}]}})
 await expect(runNextRepeatWave("j")).rejects.toThrow("configuration changed")
 expect(mocks.execute).not.toHaveBeenCalled()
})
it("does not collect delayed waves back to back",async()=>{
 mocks.rows.mockResolvedValue([baseline,{...baseline,trial:1,observedAt:new Date("2026-11-25T00:00:00Z")}])
 const r=await runNextRepeatWave("j",new Date("2026-11-25T01:00:00Z"))
 expect(r.trial).toBeNull();expect(mocks.execute).not.toHaveBeenCalled()
})
it("does not spend on another wave after detecting model drift",async()=>{
 mocks.rows.mockResolvedValue([baseline,{...baseline,trial:1,observedAt:new Date("2026-11-20T00:00:00Z"),sourceEvidence:{responseMetadata:{truncated:false,resolvedModel:"new-model"}}}])
 const r=await runNextRepeatWave("j",new Date("2026-11-25T00:00:00Z"))
 expect(r.trial).toBeNull();expect(r.summary.platforms[0].identityBlocked).toBe(true)
 expect(mocks.execute).not.toHaveBeenCalled()
})
it("requires known model identity before preparing paid repeats",async()=>{
 mocks.load.mockResolvedValue({...job,analysisSnapshot:{...job.analysisSnapshot,repeatPlan:undefined}})
 mocks.rows.mockResolvedValue([{...baseline,sourceEvidence:{responseMetadata:{truncated:false}}}])
 await expect(prepareRepeatPanel("j")).rejects.toThrow("model identity")
 expect(mocks.execute).not.toHaveBeenCalled()
})
