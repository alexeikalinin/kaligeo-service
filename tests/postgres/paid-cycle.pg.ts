import { coverageProposal } from "@/lib/coverage/approval"
import { POST as approve } from "@/app/api/admin/jobs/[id]/questions/route"
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "fixture-owner" }) }) }))
import { afterEach, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { TIER_CONFIG } from "@/lib/gates"
import { paidAudit } from "../fixtures/paid-audit"
import { cardsVersion } from "@/lib/questions/question-cards"
import { METHODOLOGY_VERSION } from "@/lib/analysis/query-methodology"
import { prisma } from "@/lib/prisma"
import { activateSubscriptionForJob } from "@/lib/billing/subscription"
import { reportDelivery } from "@/lib/report/report-delivery"
import { followupBaselineScore } from "@/lib/report/followup-score"
import { buildPdfData } from "@/lib/report/pdf-data"
import { POST as renderInternal } from "@/app/api/report/generate-pdf/route"
import { GET } from "@/app/api/report/[id]/download-pdf/route"
import { NextRequest } from "next/server"
const ext = vi.hoisted(() => ({
  send: vi.fn(),
  queue: vi.fn(),
  bank: vi.fn(),
  reply: vi.fn(),
  pause:vi.fn(),
  outage:vi.fn(),
  alert:vi.fn(),
  pdf: vi.fn(),
  notify: vi.fn(),
}))
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: ext.send }
  },
}))
vi.mock("@trigger.dev/sdk/v3", () => ({
  wait:{for:ext.pause},
  task: (v: unknown) => v,
  schedules: { task: (v: unknown) => v },
  tasks: { trigger: ext.queue },
  idempotencyKeys: { create: async (k: string) => k },
  AbortTaskRunError: class extends Error {},
}))
vi.mock("@/lib/billing/alfabank", () => ({ merchantForMarket: () => ({}), chargeBinding: ext.bank }))
vi.mock("@/lib/billing/yookassa", () => ({ chargeSavedMethod: vi.fn() }))
vi.mock("@/lib/notify", () => ({
  notifySubscriptionCharged: ext.notify,
  notifySubscriptionCanceled: ext.notify,
  notifySubscriptionPastDue: ext.notify,
  notifyAuditCompleted: ext.notify,
  notifyAuditFailed: ext.notify,
  notifyProviderReserve:ext.alert,
}))
vi.mock("@/lib/questions/review-notification", () => ({ notifyReviewReady: ext.notify }))

vi.mock("@/lib/ai-clients/preflight", () => ({
  ensurePlatformsReady: async () => [],
  PlatformPreflightError: class extends Error {},
}))
vi.mock("@/lib/agents/website-analysis-agent", () => ({
  runWebsiteAnalysisAgent: async () => ({
    description: "Доставка цветов",
    services: [],
    targetAudience: "Покупатели",
  }),
}))
vi.mock("@/lib/agents/competitor-discovery-agent", () => ({ discoverCompetitors: async () => [] }))
vi.mock("@/lib/ai-clients", () => {
  const platforms = [
    "CHATGPT",
    "GEMINI",
    "YANDEXGPT",
    "CLAUDE",
    "PERPLEXITY",
    "DEEPSEEK",
    "GIGACHAT",
    "ALISA",
    "GROK",
  ]
  return {
    getActivePlatforms: () => platforms,
    AI_CLIENTS: Object.fromEntries(
      platforms.map((platform) => [
        platform,
        { isConfigured: () => true, queryMeasured: (q: string) => {ext.outage(platform,q);return ext.reply(platform, q)} },
      ]),
    ),
  }
})
vi.mock("@/lib/agents/analysis-agent", () => ({
  runAnalysisAgent: async () => "QA",
  runCompetitorGapsAgent: async () => [],
}))
vi.mock("@/lib/agents/content-agent", () => ({ runContentAgent: async () => ({}) }))
vi.mock("@/lib/agents/semantic-analysis-agent", () => ({
  runSemanticAnalysisAgent: async () => ({ classified: 0, total: 0 }),
}))
vi.mock("@/lib/report/action-plan-gen", () => ({
  generateActionPlan: async () => ({ "30d": [], "60d": [], "90d": [] }),
}))
vi.mock("@/lib/agents/growth-plan-agent", () => ({
  runGrowthPlanAgent: async () => ({ "30d": [], "60d": [], "90d": [] }),
}))
import { auditPipeline } from "@/trigger/audit-pipeline"
import { monitoringTask } from "@/trigger/monitoring"
import { subscriptionBilling } from "@/trigger/subscription-billing"
const run = (task: unknown, payload = {}) => (task as { run: (p: unknown) => Promise<unknown> }).run(payload)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
it.for(["MONITOR_START", "MONITOR_PRO", "MONITOR_AGENT"] as const)(
  "two delivered %s audits and two measured midpoints with no outbound requests",
  async (tier, { onTestFinished }) => {
    vi.clearAllMocks()
    const config = TIER_CONFIG[tier],
      full = config.platforms.length * config.queryCount,
      short = config.platforms.length * 5
    const network = vi.fn(() => {
      throw Error("External network forbidden")
    })
    const offlineFetch = globalThis.fetch
    vi.stubEnv("INTERNAL_SECRET","test-only")
    ext.pdf.mockImplementation((url:string,options:RequestInit)=>renderInternal(new NextRequest(url,options as never)))
    vi.stubGlobal("fetch", (url: string, options: RequestInit) =>
      String(url).startsWith("data:") ? offlineFetch(url, options) : String(url)==="https://app.kaligeo.by/api/report/generate-pdf"?ext.pdf(url,options):network(),
    )
    vi.stubEnv("ADMIN_SESSION_TOKEN", "fixture-owner")
    vi.stubEnv("TECHNICAL_AUDIT_ENABLED", "false")
    vi.stubEnv("PAID_INSIGHTS_DISABLED","true")
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = Date.now(),
      day = (n: number) => vi.setSystemTime(start + n * 86400000)
    const fixture = paidAudit(tier)
    const { businessMap, businessMapReview, questionCards, questionReview } = fixture.analysisSnapshot
    const { companyName, websiteUrl, niche, selectedPlatforms, generatedQueries } = fixture
    const email = randomUUID() + "@example.test"
    const client = await prisma.client.create({ data: { email, companyName, websiteUrl } })
    onTestFinished(async () => {
      await prisma.subscription.updateMany({
        where: { clientId: client.id },
        data: { status: "CANCELED", nextChargeAt: null },
      })
    })
    const first = await prisma.auditJob.create({
      data: {
        clientId: client.id,
        clientEmail: email,
        companyName,
        websiteUrl,
        niche,
        market: "by",
        tier,
        competitors: [],
        selectedPlatforms,
        generatedQueries,
        status: "PENDING_PAYMENT",
      },
    })
    ext.notify.mockResolvedValue(undefined)
    ext.queue.mockResolvedValue({})
    ext.send.mockResolvedValue({ data: { id: "fake" }, error: null })
    ext.bank.mockResolvedValue({ ok: true })
    const load = (id: string) =>
      prisma.auditJob.findUniqueOrThrow({ where: { id }, include: { report: true, queryResults: true } })
    ext.reply.mockImplementation(async (platform: string, query: string) => ({
      response:
        generatedQueries.indexOf(query) % 3 === 0 || query.includes("FlowerShop")
          ? "FlowerShop предлагает доставку букета в Минске."
          : "Сравните цены и сроки в нескольких магазинах.",
      metadata: {
        completionStatus: "normal",
        truncated: false,
        resolvedModel: "fixture-" + platform,
        refusal: false,
      },
    }))
    const pending = {
      businessMap,
      businessMapReview,
      questionCards,
      questionReview: { ...questionReview, state: "pending" },
      questionCardsVersion: cardsVersion(generatedQueries, businessMap),
      questionSetVersion: METHODOLOGY_VERSION,
    }
    await prisma.auditJob.update({
      where: { id: first.id },
      data: {
        paidAt: new Date(),
        status: "GENERATING_QUERIES",
        analysisSnapshot: JSON.parse(JSON.stringify(pending)),
      },
    })
    const plan = coverageProposal(pending, generatedQueries)!
    const submit = async (hash: string) =>
      approve(
        new NextRequest("https://example.test/questions", {
          method: "POST",
          body: JSON.stringify({
            action: "approve",
            version: questionReview.hash,
            coverageHash: hash,
            attestCoverage: true,
            budgetUsd: "50",
            queries: generatedQueries,
          }),
        }),
        { params: Promise.resolve({ id: first.id }) },
      )
    expect((await submit("outdated")).status).toBe(409)
    expect(ext.queue).not.toHaveBeenCalled()
    expect((await submit(plan.hash)).status).toBe(200)
    expect((await submit(plan.hash)).status).toBe(409)
    expect(ext.queue).toHaveBeenCalledTimes(1)
    await activateSubscriptionForJob({
      jobId: first.id,
      clientId: client.id,
      tier: first.tier,
      market: "by",
      provider: "alfabank",
      bindingId: "fake",
    })
    let refused=false
    ext.alert.mockResolvedValue(undefined)
    ext.pause.mockImplementation(async()=>{
      const paused=await load(first.id)
      expect(paused.errorMessage).toContain("Ожидаем пополнения")
      expect(paused.status).toBe("EXECUTING_QUERIES")
      expect(paused.queryResults.length).toBeGreaterThan(0)
    })
    ext.outage.mockImplementation((platform,query)=>{
      if(!refused&&platform===selectedPlatforms[0]&&query===generatedQueries[1]){
        refused=true
        throw Object.assign(new Error("Insufficient balance"),{status:402})
      }
    })
    await run(auditPipeline, { jobId: first.id })
    expect(ext.pause).toHaveBeenCalledTimes(1)
    expect(ext.alert).toHaveBeenCalledTimes(1)
    expect(ext.outage).toHaveBeenCalledTimes(full+1)
    const initial = await load(first.id)
    expect(initial.status).toBe("COMPLETED")
    expect(initial.queryResults).toHaveLength(full)
    expect(ext.reply).toHaveBeenCalledTimes(full)
    day(15)
    await run(monitoringTask)
    expect(ext.reply).toHaveBeenCalledTimes(full + short)
    day(30)
    await run(subscriptionBilling)
    expect(ext.bank).toHaveBeenCalledTimes(1)
    const renewal = await prisma.auditJob.findFirstOrThrow({ where: { baselineJobId: first.id } })
    expect(renewal.aiBudgetUsd).toBe(50)
    const dispatch = ext.queue.mock.calls.find(
      (args) => args[0] === "audit-pipeline" && args[1].jobId === renewal.id,
    )
    expect(dispatch?.[1]).toEqual({ jobId: renewal.id })
    await run(auditPipeline, dispatch![1])
    const current = await load(renewal.id)
    expect(current.status).toBe("COMPLETED")
    expect(current.pdfUrl).toBeNull()
    expect(current.queryResults).toHaveLength(full)
    expect(reportDelivery(current).payload.questionCoverage.state).toBe("covered")
    expect(followupBaselineScore(current, initial)).toBe(initial.report!.overallScore)
    expect(
      buildPdfData({ ...current, baselineJob: initial })
        .data.brief?.sections.find((s) => s.id === "change")
        ?.lines.join(" "),
    ).toContain("0 п.п.")
    await run(auditPipeline, { jobId: renewal.id })
    expect(ext.send).toHaveBeenCalledTimes(2)
    expect(ext.send.mock.calls[1][1]).toEqual({ idempotencyKey: "audit-report/" + renewal.id })
    expect(ext.pdf).toHaveBeenCalledTimes(2)
    const download = async (token: string) =>
      GET(new NextRequest("https://example.test/download?token=" + token), {
        params: Promise.resolve({ id: renewal.id }),
      })
    expect((await download("invalid")).status).toBe(403)
    expect((await download(renewal.reportToken)).status).toBe(200)
    day(45)
    await run(monitoringTask)
    expect(ext.reply).toHaveBeenCalledTimes(2 * (full + short))
    expect(buildPdfData(await load(renewal.id)).data.brief?.sections.some((s) => s.id === "midpoint")).toBe(
      true,
    )
    for (const id of [first.id, renewal.id]) {
      expect((await load(id)).analysisSnapshot).toMatchObject({ monitoringCadence: { state: "completed" } })
      expect(await prisma.measurementObservation.count({ where: { jobId: id, status: "COMPLETED" } })).toBe(
        full + short,
      )
    }
    await prisma.subscription.update({
      where: { id: renewal.subscriptionId! },
      data: { status: "CANCELED", canceledAt: new Date() },
    })
    day(60)
    await run(subscriptionBilling)
    await run(monitoringTask)
    expect(ext.bank).toHaveBeenCalledTimes(1)
    expect(ext.reply).toHaveBeenCalledTimes(2 * (full + short))
    expect(network).not.toHaveBeenCalled()
  },
  240000,
)
