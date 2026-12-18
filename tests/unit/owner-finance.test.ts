import { expect, it, vi, afterEach } from "vitest"
import { economics, parseCosts, totals } from "@/lib/billing/owner-finance"
import { settledMonitorOrder } from "@/lib/billing/monitor-price"
import { tariffMinor } from "@/lib/billing/prices"
import { providerStatus } from "@/lib/provider-status"
import { refreshDeepseek } from "@/lib/deepseek-balance"
const save = vi.hoisted(() => vi.fn())
vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: vi.fn(async () => []), serviceInquiry: { create: save } } }))
vi.mock("@/lib/ai-clients", () => ({ getActivePlatforms: () => ["CLAUDE"] }))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  save.mockClear()
})
const job = {
  tier: "ADVANCED",
  market: "by",
  status: "COMPLETED",
  paidAt: new Date(),
  quotedMinor: 69900,
  aiUsage: { a: { provider: "A", estimatedUsd: 2 } },
}
it("keeps historical orders and accepts only their quoted amount", () => {
  expect(tariffMinor(job.tier, "by")).toBe(69900)
  expect(tariffMinor("MONITOR_AGENT", "by")).toBe(59900)
  const frozen = { ...job, tier: "MONITOR_AGENT", id: "x" }
  const receipt = { paid: true, currency: "933", orderNumber: "x", amount: 69900 }
  expect(settledMonitorOrder(frozen, receipt)).toBe(true)
  expect(settledMonitorOrder(frozen, { ...receipt, amount: 59900 })).toBe(false)
  expect(economics({ ...job, quotedMinor: null }, 3).profit).toBeNull()
  expect(economics({ ...job, quotedMinor: 89900 }, 3).profit).toBe(89300)
})
it("distinguishes reserves from actual costs and preserves incomplete totals", () => {
  const a = economics(job, 3)
  expect(a.cost).toBe(600)
  expect(a.usage.providers[0][1].known).toBe(2)
  expect(economics(job).profit).toBeNull()
  const b = economics({ ...job, aiUsage: { ...job.aiUsage, b: { reservedUsd: 1 } } }, 3)
  expect(b.scenario).toBe(69000)
  expect(totals([a, b])).toMatchObject({ profit: null, revenue: 139800, missing: 1 })
  expect(economics({ ...job, aiUsage: {} }, 3).cost).toBeNull()
})
it("reconciles expenses and refunds in minor units even at zero margin", () => {
  const data = new FormData()
  for (const [k, v] of Object.entries({
    received: "699",
    refund: "600",
    fees: "1,01",
    other: "7.99",
    ai: "90",
  }))
    data.set(k, v)
  const c = economics({ ...job, ownerCosts: parseCosts(data) })
  expect(c.reconciled).toBe(true)
  expect(totals([c, c])).toMatchObject({ revenue: 19800, cost: 19800, profit: 0, margin: 0 })
  data.set("ai", "-1")
  expect(() => parseCosts(data)).toThrow()
})
it("shows all nine platforms when only one is configured", async () => {
  const rows = await providerStatus()
  expect(new Set(rows.map((r) => r.platform)).size).toBe(9)
  expect(rows.filter((r) => !r.connected)).toHaveLength(8)
  expect(rows.every((r) => r.balance === null && r.warnings.length)).toBe(true)
})
it("only saves a matching DeepSeek wallet and preserves the last balance on failure", async () => {
  vi.stubEnv("DEEPSEEK_API_KEY", "mock")
  vi.stubGlobal("fetch", async () =>
    Response.json({ is_available: false, balance_infos: [{ currency: "USD", total_balance: "0.004" }] }),
  )
  expect(await refreshDeepseek("CNY", 2)).toBe(false)
  expect(await refreshDeepseek("USD", 2)).toBe(true)
  expect(save.mock.calls[0][0].data.payload).toMatchObject({ amount: 0.004, available: false, source: "api" })
  vi.stubGlobal("fetch", async () => {
    throw Error()
  })
  expect(await refreshDeepseek("USD", 2)).toBe(false)
  expect(save).toHaveBeenCalledTimes(1)
})

it("trusts a fresh GigaChat worker probe when the web process has no local key",async()=>{
 const {prisma}=await import("@/lib/prisma")
 vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{kind:"platform-preflight",platform:"GIGACHAT",payload:{result:{status:"ok",checkedAt:new Date().toISOString()}}}])
 const row=(await providerStatus()).find(r=>r.platform==="GIGACHAT")
 expect(row?.connected).toBe(true)
 expect(row?.warnings).toEqual(["Остаток неизвестен"])
})
