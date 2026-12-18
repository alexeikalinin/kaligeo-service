import { it, vi, expect } from "vitest"
import { NextRequest } from "next/server"

const { trigger, job } = vi.hoisted(() => ({
  trigger: vi.fn().mockResolvedValue({ id: "local-test" }),
  job: { id: "by-sandbox", market: "by", tier: "BASIC", companyName: "QA BY", clientId: null,
    alfaBankOrderId: process.env.QA_BY_ORDER_ID, paidAt: null as Date | null, status: "PENDING_PAYMENT" },
}))
vi.mock("@trigger.dev/sdk/v3", () => ({ tasks: { trigger } }))
vi.mock("@/trigger/audit-pipeline", () => ({ auditPipeline: {} }))
vi.mock("@/lib/notify", () => ({ notifyAuditStarted: vi.fn().mockResolvedValue(undefined) }))
vi.mock("@/lib/prisma", () => ({ prisma: { auditJob: {
  findUnique: async () => ({ ...job }),
  updateMany: async ({ where, data }: { where: { id: string, paidAt: null }, data: Partial<typeof job> }) => {
    if (where.id !== job.id || where.paidAt !== job.paidAt) return { count: 0 }
    Object.assign(job, data)
    return { count: 1 }
  },
} } }))

// Optional read-only check against an existing paid BASIC test order. No live DB or queue.
it.skipIf(!process.env.QA_BY_ORDER_ID)("BY sandbox: paid 149 BYN dispatches one audit on repeated status checks", async () => {
  expect(process.env.ALFABANK_SANDBOX).toBe("true")
  const original = globalThis.fetch
  const getStatus = vi.fn(async (url: string, options: RequestInit) => {
    expect(url).toBe("https://abby.rbsuat.com/payment/rest/getOrderStatusExtended.do")
    const response = await original(url, { ...options, redirect: "error", signal: AbortSignal.timeout(10000) })
    expect(await response.clone().json()).toMatchObject({ orderStatus: 2, currency: "933", amount: 14900 })
    return response
  })
  vi.stubGlobal("fetch", getStatus)
  try {
    const { GET } = await import("@/app/api/payment/status/route")
    for (let i = 0; i < 2; i++) {
      const result = await GET(new NextRequest("https://app.kaligeo.by/api/payment/status?jobId=by-sandbox"))
      expect(await result.json()).toMatchObject({ paid: true })
    }
    expect(job.paidAt).toBeInstanceOf(Date)
    expect(job.status).toBe("PENDING")
    expect(getStatus).toHaveBeenCalledTimes(1)
    expect(trigger).toHaveBeenCalledTimes(1)
    expect(trigger).toHaveBeenCalledWith("audit-pipeline", { jobId: job.id })
  } finally {
    vi.unstubAllGlobals()
  }
}, 15000)
