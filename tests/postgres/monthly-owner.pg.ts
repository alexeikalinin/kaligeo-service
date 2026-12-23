import { createPublicDraft } from "@/lib/audit-intake"
import { randomUUID } from "node:crypto"
import { afterEach, expect, it, vi } from "vitest"
import { prisma } from "@/lib/prisma"
import { activateSubscriptionForJob } from "@/lib/billing/subscription"
import { deleteDrafts, ProtectedAudit } from "@/lib/audit-retention"

const external = vi.hoisted(() => ({ charge: vi.fn(), queue: vi.fn(), notify: vi.fn(), measure: vi.fn() }))
vi.mock("@trigger.dev/sdk/v3", () => ({
  idempotencyKeys: {
    create: (key: string, options: { scope: string }) => (options.scope === "global" ? key : "wrong-scope"),
  },
  schedules: { task: (config: unknown) => config },
  tasks: { trigger: external.queue },
}))
vi.mock("@/lib/billing/alfabank", () => ({ merchantForMarket: () => ({}), chargeBinding: external.charge }))
vi.mock("@/lib/billing/yookassa", () => ({ chargeSavedMethod: external.charge }))
vi.mock("@/lib/agents/monitoring-agent", () => ({ runMonitoringAgent: external.measure }))
vi.mock("@/lib/notify", () => ({
  notifySubscriptionCharged: external.notify,
  notifySubscriptionCanceled: external.notify,
  notifySubscriptionPastDue: external.notify,
}))
import { subscriptionBilling, recoverRenewals } from "@/trigger/subscription-billing"
import { monitoringTask } from "@/trigger/monitoring"

const run = (task: unknown) => (task as { run(): Promise<unknown> }).run()
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it("one paid period, one midpoint measurement and one renewal, even on overlapping runs and queue failure", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  const start = Date.now()
  const day = (n: number) => vi.setSystemTime(start + n * 86400000)
  day(0)
  external.charge.mockResolvedValue({ ok: true })
  external.notify.mockResolvedValue(undefined)
  external.measure.mockResolvedValue({
    coverage: 1,
    alertLevel: "ok",
    panelBaselineRate: 0.2,
    panelCurrentRate: 0.4,
    summary: "Синтетика: 3 из 15 → 6 из 15",
  })
  const companyName = "Вымышленный магазин Север"
  const email = randomUUID() + "@example.test"
  const client = await prisma.client.create({
    data: { email, companyName, websiteUrl: "https://sever.example.test" },
  })
  const data = {
    clientId: client.id,
    companyName,
    websiteUrl: client.websiteUrl!,
    clientEmail: email,
    market: "by",
    niche: "магазин",
    competitors: [],
    selectedPlatforms: [],
    tier: "MONITOR_START" as const,
  }
  const drafts = await Promise.all([
    createPublicDraft({ ...data, status: "PENDING_PAYMENT" }),
    createPublicDraft({ ...data, status: "PENDING_PAYMENT", websiteUrl: data.websiteUrl + "/" }),
  ])
  expect(drafts.filter(Boolean)).toHaveLength(1)
  await deleteDrafts(drafts.flatMap((d) => (d ? [d.id] : [])))
  const job = await prisma.auditJob.create({
    data: { ...data, status: "COMPLETED", paidAt: new Date(), completedAt: new Date() },
  })
  const activate = () =>
    activateSubscriptionForJob({ ...data, jobId: job.id, provider: "alfabank", bindingId: "fake" })
  await Promise.all([activate(), activate()])
  const subs = await prisma.subscription.findMany({ where: { clientId: client.id } })
  expect(subs).toHaveLength(1)
  const sub = subs[0]
  expect(sub.status).toBe("ACTIVE")
  expect(sub.nextChargeAt?.getTime()).toBe(start + 30 * 86400000)
  day(14)
  await run(monitoringTask)
  expect(external.measure).not.toHaveBeenCalled()
  day(15)
  await Promise.all([run(monitoringTask), run(monitoringTask)])
  expect(external.measure).toHaveBeenCalledTimes(1)
  const stored=await prisma.auditJob.findUniqueOrThrow({where:{id:job.id}})
  expect(stored.analysisSnapshot).toMatchObject({monitoringCadence:{state:"completed",panel:{before:0.2,after:0.4}}})
  day(29)
  await run(monitoringTask)
  await run(subscriptionBilling)
  expect(external.measure).toHaveBeenCalledTimes(1)
  expect(external.charge).not.toHaveBeenCalled()
  day(30)
  external.queue.mockRejectedValueOnce(Error("offline")).mockResolvedValue({})
  await Promise.all([run(subscriptionBilling), run(subscriptionBilling)])
  expect(external.charge).toHaveBeenCalledTimes(1)
  expect(external.charge.mock.calls[0][0]).toMatchObject({ amount: 9900, currency: "933" })
  const jobs = await prisma.auditJob.findMany({ where: { subscriptionId: sub.id } })
  expect(jobs).toHaveLength(2)
  const renewal = jobs.find((j) => j.id !== job.id)!
  expect(renewal).toMatchObject({
    baselineJobId: job.id,
    recurringFrequency: "monthly",
    source: "renewal-pending",
    status: "PENDING",
  })
  day(31)
  await run(recoverRenewals)
  await run(subscriptionBilling)
  expect(external.queue).toHaveBeenCalledTimes(2)
  expect(external.queue.mock.calls[1]).toEqual(external.queue.mock.calls[0])
  expect(external.charge).toHaveBeenCalledTimes(1)
  await prisma.auditJob.update({
    where: { id: renewal.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  })
  await prisma.subscription.update({
    where: { id: sub.id },
    data: { status: "CANCELED", canceledAt: new Date() },
  })
  day(45)
  await run(monitoringTask)
  expect(external.measure).toHaveBeenCalledTimes(2)
  day(60)
  await run(monitoringTask)
  await run(subscriptionBilling)
  expect(external.measure).toHaveBeenCalledTimes(2)
  expect(external.charge).toHaveBeenCalledTimes(1)
  const draft = await prisma.auditJob.create({ data: { ...data, status: "FAILED" } })
  await expect(deleteDrafts([job.id, draft.id])).rejects.toThrow(ProtectedAudit)
  expect(await deleteDrafts([draft.id])).toBe(1)
  expect(await prisma.auditJob.count({ where: { clientId: client.id } })).toBe(2)
})

vi.mock("@/lib/ai-clients", () => ({ getActivePlatforms: () => ["CLAUDE", "PERPLEXITY"] }))
vi.mock("@/lib/ai-clients/preflight", () => ({ DASHBOARDS: {} }))
it("renders separate provider risks and monitoring in the owner dashboard", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server")
  const { default: Operations } = await import("@/app/admin/(protected)/operations")
  const { default: Reserves } = await import("@/app/admin/(protected)/usage/reserves")
  const { providerStatus } = await import("@/lib/provider-status")
  const check = await prisma.serviceInquiry.create({
    data: {
      kind: "provider-balance",
      payload: { platform: "CLAUDE", amount: 2, threshold: 5, currency: "USD" },
    },
  })
  try {
    const statuses = await providerStatus()
    expect(statuses.find((s) => s.platform === "CLAUDE")?.warnings).toContain("Остаток на пороге или ниже")
    expect(statuses.find((s) => s.platform === "PERPLEXITY")?.warnings).toContain("Остаток неизвестен")
    const html = renderToStaticMarkup(await Operations({ market: "by" }))
    expect(html).toContain("Мониторинг")
    expect(html).toContain("проверить 9 из 9")
    const reserves = renderToStaticMarkup(await Reserves())
    expect(reserves).toContain("2 USD")
    expect(reserves).toContain("Оценка остатка 2.00 USD")
    expect(reserves).toContain("пополнить")
    expect(reserves).toContain("Остаток неизвестен")
  } finally {
    await prisma.serviceInquiry.delete({ where: { id: check.id } })
  }
})
