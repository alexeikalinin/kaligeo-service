import { describe, it, expect, vi } from "vitest"
import { awaitFunding, projectedFunds, fundingBlocks } from "@/lib/provider-funding"
import { classifyProbeError } from "@/lib/ai-clients/provider-error"
const mock = vi.hoisted(() => ({
  probe: vi.fn(),
  pause: vi.fn(),
  alert: vi.fn(),
  update: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
}))
vi.mock("@trigger.dev/sdk/v3", () => ({ wait: { for: mock.pause } }))
vi.mock("@/lib/ai-clients/preflight", () => ({
  ensurePlatformsReady: mock.probe,
  PlatformPreflightError: class extends Error {},
}))
vi.mock("@/lib/notify", () => ({ notifyProviderReserve: mock.alert }))
vi.mock("@/lib/prisma", () => ({
  prisma: { auditJob: { updateMany: mock.update, findUnique: mock.read }, $executeRaw: mock.save },
}))
import { fundedPlatforms, FundingRunStopped } from "../../trigger/funding-gate"
const ok = { platform: "GEMINI", status: "ok" },
  blocked = { platform: "CLAUDE", status: "error", reason: "payment" }
describe("Платёжная пауза", () => {
  it("continues after top up and never checks a healthy model twice", async () => {
    mock.probe
      .mockResolvedValueOnce([ok, blocked])
      .mockResolvedValueOnce([{ platform: "CLAUDE", status: "ok" }])
    mock.alert.mockResolvedValue(undefined)
    mock.update.mockResolvedValue({ count: 1 })
    mock.read.mockImplementation(async () => ({
      status: "PENDING",
      errorMessage: mock.update.mock.calls.at(-1)?.[0].data.errorMessage,
    }))
    const result = await fundedPlatforms("test", ["GEMINI", "CLAUDE"])
    expect(result.every((r) => r.status === "ok")).toBe(true)
    expect(mock.probe.mock.calls[1][1]).toEqual(["CLAUDE"])
    expect(mock.pause).toHaveBeenCalledWith({ minutes: 15 })
    expect(mock.update.mock.calls.at(-1)?.[0].data).toEqual({ errorMessage: null })
    expect(mock.alert).toHaveBeenCalledTimes(1)
  })
  it("honours a stopped order", async () => {
    mock.probe.mockResolvedValueOnce([blocked])
    mock.update.mockResolvedValueOnce({ count: 0 })
    await expect(fundedPlatforms("job", ["CLAUDE"])).rejects.toBeInstanceOf(FundingRunStopped)
  })
  it("never loses an unavailable provider when a response is missing", async () => {
    const pause = vi.fn(),
      probe = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([ok])
    await awaitFunding([{ ...ok, status: "error", reason: "quota" }], pause, probe)
    expect(pause).toHaveBeenCalledTimes(2)
  })
  it("distinguishes a billing error from transient throttling", () => {
    expect(
      fundingBlocks([
        { platform: "A", ...classifyProbeError({ status: 402 }) },
        { platform: "B", ...classifyProbeError({ status: 429 }) },
      ]),
    ).toEqual(["A"])
  })
  it("subtracts unknown-cost reservations and never converts foreign currencies implicitly", () => {
    const baseline = { currency: "USD", amount: 10, threshold: 3 }
    expect(projectedFunds(baseline, 4, 3)).toEqual({ remaining: 3, low: true })
    expect(projectedFunds(baseline, 12, 0)?.remaining).toBe(0)
    expect(projectedFunds({ ...baseline, currency: "RUB" }, 2, 2)).toBeNull()
    expect(projectedFunds(null, 0, 0)).toBeNull()
  })
})
