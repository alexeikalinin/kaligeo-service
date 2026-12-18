import { describe, expect, it } from "vitest"
import { monitorPrice, settledMonitorOrder } from "@/lib/billing/monitor-price"
describe("monitoring settlement", () => {
  const job = { id: "test-job", tier: "MONITOR_START", market: "by" }
  const receipt = { paid: true, amount: 9900, currency: "933", orderNumber: job.id }
  it("requires the complete paid receipt for this subscription", () => {
    expect(settledMonitorOrder(job, receipt)).toBe(true)
    for (const change of [
      { paid: false },
      { amount: 99 },
      { currency: "643" },
      { orderNumber: "other" },
      { errorCode: 5 },
      { currency: undefined },
      { orderNumber: undefined },
      { amount: undefined },
    ]) {
      expect(settledMonitorOrder(job, { ...receipt, ...change })).toBe(false)
    }
  })
  it("rejects unknown markets and one-off products", () => {
    expect(monitorPrice("BASIC", "by")).toBeNull()
    expect(monitorPrice("MONITOR_PRO", "other")).toBeNull()
    expect(monitorPrice("MONITOR_AGENT", "by")).toEqual({ amount: 59900, currency: "933" })
    expect(monitorPrice("MONITOR_PRO", "ru")).toEqual({ amount: 999000, currency: "643" })
  })
})
