import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
vi.mock("@/lib/ai-clients/preflight",()=>({ensurePlatformsReady:(...args:unknown[])=>state.ready(...args),PlatformPreflightError:class extends Error{}}))
vi.mock("@/lib/analysis/entity-visibility", async original => ({ ...await original<typeof import("@/lib/analysis/entity-visibility")>(),projectEntityAnswers:(rows:unknown[])=>rows }))
vi.mock("@/lib/questions/review-notification", () => ({ notifyReviewReady: async () => undefined }))
/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest"
const state = vi.hoisted(() => ({ ready:vi.fn(),job: {} as any, rows: [] as any[], execute: vi.fn(), generate: vi.fn(), report: vi.fn(), approved: vi.fn() }))
vi.mock("@/lib/questions/review", async (original) => ({ ...await original<typeof import("@/lib/questions/review")>(), isQuestionSetApproved: (...args: any[]) => state.approved(...args) }))
vi.mock("@/lib/agents/question-review-agent", () => ({ reviewQuestions: async () => [] }))
vi.mock("@/lib/questions/question-cards", async original => ({ ...await original<typeof import("@/lib/questions/question-cards")>(), assertCardsApproved: () => undefined }))
vi.mock("@trigger.dev/sdk/v3", () => ({ AbortTaskRunError:class extends Error{},task: (options: any) => options, tasks: { trigger: vi.fn() } }))
vi.mock("@/trigger/post-audit-sequence", () => ({ postAuditSequence: {} }))
vi.mock("@/lib/prisma", () => ({ prisma: {
  $executeRaw:vi.fn().mockResolvedValue(1),
  auditJob: { findUniqueOrThrow: async () => ({ ...state.job }), update: async ({ data }: any) => Object.assign(state.job, data) },
  queryResult: { update:vi.fn(),findMany: async () => state.rows, deleteMany: async ({ where }: any) => { state.rows = where.id ? state.rows.filter(r => !where.id.in.includes(r.id)) : [] } },
  report: { upsert: (...args: any[]) => state.report(...args) },
} }))
vi.mock("@/trigger/steps/execute-queries", () => ({ executeQueriesOnPlatform: (...args: any[]) => state.execute(...args) }))
vi.mock("@/trigger/steps/generate-queries", () => ({ generateQueries: (...args: any[]) => state.generate(...args) }))
vi.mock("@/lib/ai-clients", () => ({ getActivePlatforms: () => ["CHATGPT"] }))
vi.mock("@/lib/agents/risk-agent", () => ({ assertCanStartAudit: async (p: string[]) => ({ platformsToUse: p, skippedPlatforms: [] }) }))
vi.mock("@/lib/agents/website-analysis-agent", () => ({ runWebsiteAnalysisAgent: vi.fn().mockResolvedValue({}) }))
vi.mock("@/lib/agents/analysis-agent", () => ({ runAnalysisAgent: vi.fn(), runCompetitorGapsAgent: vi.fn() }))
vi.mock("@/lib/agents/content-agent", () => ({ runContentAgent: vi.fn() }))
vi.mock("@/lib/agents/growth-plan-agent", () => ({ runGrowthPlanAgent: vi.fn() }))
vi.mock("@/lib/agents/benchmark-agent", () => ({ runBenchmarkAgent: vi.fn() }))
vi.mock("@/lib/agents/semantic-analysis-agent", () => ({ runSemanticAnalysisAgent: vi.fn() }))
vi.mock("@/lib/agents/competitor-discovery-agent", () => ({ discoverCompetitors: vi.fn().mockResolvedValue([]) }))
vi.mock("@/trigger/steps/render-pdf", () => ({ verifyReportPdf: vi.fn().mockResolvedValue(Buffer.from("%PDF-test")) }))
vi.mock("@/trigger/steps/deliver", () => ({ sendReportEmail: vi.fn(), sendFollowUpEmail: vi.fn() }))
vi.mock("@/lib/notify", () => ({ notifyAuditCompleted: vi.fn(), notifyAuditFailed: vi.fn() }))
vi.mock("@/lib/report/action-plan-gen", () => ({ generateActionPlan: vi.fn() }))
import {PlatformPreflightError} from "@/lib/ai-clients/preflight"
import { mapHash } from "@/lib/questions/business-map"
import { auditPipeline } from "@/trigger/audit-pipeline"
const run = (auditPipeline as any).run
const testMap = {entities:[],relationships:[],audiences:[],geography:[],scope:[],unknowns:[]}
const queries = Array.from({ length: 15 }, (_, i) => `q${i}`)
const answer = (q: string) => ({ id: q, jobId: "j", query: q, platform: "CHATGPT", response: "No match", brandMentioned: false, sources: [], competitors: [], sentiment: "absent", positionScore: 0, sourceCategories: {} })
beforeEach(() => {
  vi.clearAllMocks()
  state.execute.mockReset()
  state.ready.mockResolvedValue([])
  state.approved.mockReturnValue(true)
  state.job = { id: "j", source: "qa-acceptance", status: "FAILED", tier: "BASIC", companyName: "Brand", niche: "Games", websiteUrl: "https://brand.example", market: "by", competitors: [], selectedPlatforms: ["CHATGPT"], generatedQueries: queries, analysisSnapshot: { businessMap:testMap,businessMapReview:{state:"approved",hash:mapHash(testMap)},questionSetVersion: "2026-10-entity-v4" } }
  state.rows = []
})
describe("Pipeline completeness and recovery", () => {
  it("blocks all paid preparation and survey calls when the real preflight fails",async()=>{state.ready.mockRejectedValueOnce(new PlatformPreflightError([]));await expect(run({jobId:"j",validation:true})).rejects.toThrow();expect(state.generate).not.toHaveBeenCalled();expect(state.execute).not.toHaveBeenCalled();expect(state.report).not.toHaveBeenCalled();expect(state.job.status).toBe("FAILED")})
  it("stops before paid platform calls without approval", async () => {
    state.approved.mockReturnValue(false)
    const result = await run({jobId:"j",validation:true})
    expect(result.awaitingQuestionApproval).toBe(true)
    expect(state.execute).not.toHaveBeenCalled()
    expect(state.report).not.toHaveBeenCalled()
    expect(state.job.analysisSnapshot.questionReview.state).toBe("pending")
  })
  it("retains the configured BASIC platform and records an unavailable expected platform without automatic retry",async()=>{
    state.job.selectedPlatforms=["CHATGPT","YANDEXGPT"]
    state.execute.mockImplementationOnce(async (_job:string,missing:string[])=>{state.rows.push(...missing.map(answer));return{results:missing.map(answer),failures:[]}})
    const result=await run({jobId:"j",validation:true})
    expect(result.partial).toBe(true);expect(state.job.status).toBe("FAILED")
    expect(state.execute).toHaveBeenCalledOnce();expect(state.execute.mock.calls[0][2]).toBe("CHATGPT")
    expect(state.job.selectedPlatforms).toEqual(["CHATGPT","YANDEXGPT"])
    expect(state.job.executionDiagnostics.find((row:any)=>row.platform==="YANDEXGPT").failures[0]).toMatchObject({reason:"unconfigured",skipped:true})
    expect(state.job.analysisSnapshot.partialAudit.version).toBe("basic-partial-audit-v1")
    expect(state.report).not.toHaveBeenCalled()
  })
  it("returns a partial BASIC inspection result and resumes only unanswered questions", async () => {
    state.job.analysisSnapshot.measurementPassport = createMeasurementPassport(["CHATGPT"], queries)
    state.rows = queries.slice(0, 14).map(answer)
    state.execute.mockResolvedValueOnce({ results: [], failures: [{ query: "q14", error: "provider down" }] })
    expect((await run({ jobId: "j", validation: true })).partial).toBe(true)
    expect(state.job.status).toBe("FAILED")
    expect(state.report).not.toHaveBeenCalled()
    expect(state.execute.mock.calls[0][1]).toEqual(["q14"])
    state.execute.mockImplementationOnce(async (_job: string, missing: string[]) => { state.rows.push(...missing.map(answer)); return { results: missing.map(answer), failures: [] } })
    await run({ jobId: "j", validation: true })
    expect(state.generate).not.toHaveBeenCalled()
    expect(state.execute.mock.calls[1][1]).toEqual(["q14"])
    expect(state.job.status).toBe("COMPLETED")
    expect(state.job.analysisSnapshot.questionSetVersion).toBe("2026-10-entity-v4")
    expect(state.report).toHaveBeenCalledTimes(1)
  })
  it("refuses to mix historical partial answers with new requests", async () => {
    state.rows = queries.slice(0, 14).map(answer)
    await expect(run({jobId:"j",validation:true})).rejects.toThrow("no measurement passport")
    expect(state.execute).not.toHaveBeenCalled()
  })
  it("refuses configuration changes during recovery", async () => {
    state.job.analysisSnapshot.measurementPassport = {...createMeasurementPassport(["CHATGPT"],queries),hash:"different-model"}
    state.rows = queries.slice(0,14).map(answer)
    await expect(run({jobId:"j",validation:true})).rejects.toThrow("configuration changed")
    expect(state.execute).not.toHaveBeenCalled()
  })
  it("retains a newly generated question set when regeneration is retried", async () => {
    state.job.analysisSnapshot = {businessMap:testMap,businessMapReview:{state:"approved",hash:mapHash(testMap)}}
    const fresh = queries.map(q => `new-${q}`)
    state.generate.mockResolvedValue(fresh)
    state.execute.mockImplementationOnce(async () => { state.rows.push(...fresh.slice(0, 14).map(answer)); return { results: [], failures: [{ error: "down" }] } })
    expect((await run({ jobId: "j", validation: true, regenerateQuestions: true })).partial).toBe(true)
    state.execute.mockImplementationOnce(async (_job: string, missing: string[]) => { state.rows.push(...missing.map(answer)); return { results: missing.map(answer), failures: [] } })
    await run({ jobId: "j", validation: true, regenerateQuestions: true })
    expect(state.generate).toHaveBeenCalledTimes(1)
    expect(state.execute.mock.calls[1][1]).toEqual(["new-q14"])
    expect(state.job.status).toBe("COMPLETED")
  })
})

it("records a rejected BASIC survey preflight as partial and does not ask that provider again",async()=>{
 state.ready.mockResolvedValueOnce([]).mockResolvedValueOnce([{platform:"CHATGPT",status:"error",reason:"quota",message:"Исчерпана квота."}])
 const result=await run({jobId:"j",validation:true})
 expect(result.partial).toBe(true);expect(state.execute).not.toHaveBeenCalled()
 expect(state.ready.mock.calls[1][2]).toEqual({allowUnavailable:true})
 expect(state.job.executionDiagnostics[0].failures[0].reason).toBe("quota")
 expect(state.job.completedAt).toBeNull();expect(state.report).not.toHaveBeenCalled()
})

it("prepares a fresh BASIC panel despite a broken survey-only Yandex connection",async()=>{
 state.job.selectedPlatforms=["CHATGPT","GEMINI","YANDEXGPT"]
 state.job.generatedQueries=null
 state.job.analysisSnapshot={businessMap:testMap,businessMapReview:{state:"approved",hash:mapHash(testMap)}}
 state.approved.mockReturnValue(false)
 state.generate.mockResolvedValue(queries)
 state.ready.mockImplementation(async (_job:string,platforms:string[])=>{
  if(platforms.includes("YANDEXGPT"))throw new PlatformPreflightError([])
  return []
 })
 const result=await run({jobId:"j",validation:true,excludedPlatforms:[]})
 expect(result.awaitingQuestionApproval).toBe(true)
 expect(state.ready).toHaveBeenCalledOnce()
 expect(state.ready.mock.calls[0][1]).toEqual(["CHATGPT","GEMINI"])
 expect(state.ready.mock.calls[0][2]).toEqual({allowUnavailable:false})
 expect(state.generate).toHaveBeenCalledOnce();expect(state.execute).not.toHaveBeenCalled()
 expect(state.job.status).toBe("GENERATING_QUERIES")
})
it("still blocks fresh BASIC generation if an internal preparation dependency fails",async()=>{
 state.job.generatedQueries=null
 state.job.analysisSnapshot={businessMap:testMap,businessMapReview:{state:"approved",hash:mapHash(testMap)}}
 state.ready.mockRejectedValueOnce(new PlatformPreflightError([]))
 await expect(run({jobId:"j",validation:true,excludedPlatforms:[]})).rejects.toThrow()
 expect(state.ready.mock.calls[0][1]).toEqual(["CHATGPT","GEMINI"])
 expect(state.generate).not.toHaveBeenCalled();expect(state.execute).not.toHaveBeenCalled()
})
