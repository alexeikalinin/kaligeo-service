import { beforeEach, expect, it, vi } from "vitest"
const m = vi.hoisted(() => ({ save: vi.fn(), last: vi.fn(), notify: vi.fn(), status: vi.fn() }))
vi.mock("@trigger.dev/sdk/v3", () => ({ schedules: { task: (config: unknown) => config } }))
vi.mock("@/lib/prisma", () => ({ prisma: { serviceInquiry: { create: m.save, findFirst: m.last } } }))
vi.mock("@/lib/provider-status", () => ({ providerStatus: m.status }))
vi.mock("@/lib/notify", () => ({ notifyProviderReserve: m.notify }))
import { checkReserves } from "@/trigger/provider-reserves"
import { recordProviderFailure } from "@/lib/ai-clients/provider-failure"
const run = () => (checkReserves as unknown as { run(): Promise<unknown> }).run()
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("PROVIDER_RESERVE_ALERTS", "true")
})
it("reports changed risks, suppresses hourly repeats and retries failed delivery", async () => {
  m.status.mockResolvedValue([{ platform: "CLAUDE", warnings: ["Пополнить"] }])
  m.notify.mockRejectedValueOnce(Error("offline"))
  await expect(run()).rejects.toThrow("offline")
  expect(m.save).not.toHaveBeenCalled()
  await run()
  m.last.mockResolvedValue({ createdAt: new Date(), payload: m.save.mock.calls[0][0].data.payload })
  await run()
  expect(m.notify).toHaveBeenCalledTimes(2)
  m.status.mockResolvedValue([{ platform: "PERPLEXITY", warnings: ["Ошибка оплаты"] }])
  await run()
  expect(m.notify).toHaveBeenCalledTimes(3)
  vi.unstubAllEnvs()
})
it("retains a classified credit failure without the provider message", async () => {
  await recordProviderFailure("CLAUDE", new Error("insufficient credit - sensitive detail"))
  expect(m.save.mock.calls[0][0].data.payload.result.reason).toBe("payment")
  expect(JSON.stringify(m.save.mock.calls)).not.toContain("sensitive detail")
  vi.unstubAllEnvs()
})
