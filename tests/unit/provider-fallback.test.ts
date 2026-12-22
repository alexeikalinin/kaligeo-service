import { describe, it, expect, vi } from "vitest"
import { backupMiddleware, fallbackFrom } from "@/lib/analysis/provider-fallback"
import { usageSummary, type UsageLine } from "@/lib/analysis/usage-summary"
import { wrapLanguageModel } from "ai"
import { MockLanguageModelV3 } from "ai/test"

describe("internal provider failover", () => {
  it("routes an outage once, preserving input and avoiding provider-specific settings", async () => {
    const primary = new MockLanguageModelV3({
      modelId: "primary",
      doGenerate: async () => {
        throw Object.assign(Error("busy"), { statusCode: 429 })
      },
    })
    const generate = vi.fn(async () => {
      expect(fallbackFrom()).toBe("primary")
      return {} as never
    })
    const backup = new MockLanguageModelV3({ doGenerate: generate })
    const m = wrapLanguageModel({ model: primary, middleware: backupMiddleware(backup) })
    await m.doGenerate({ prompt: [], maxOutputTokens: 250, providerOptions: { google: { test: true } } })
    expect(generate).toHaveBeenCalledTimes(1)
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: [], maxOutputTokens: 250, providerOptions: undefined }),
    )
    expect(fallbackFrom()).toBeUndefined()
  })
  it.each([
    Error("budget"),
    Object.assign(Error("invalid input"), { status: 400 }),
    Object.assign(Error("policy"), { statusCode: 403 }),
  ])("does not bypass limits or policy errors", async (error) => {
    const primary = new MockLanguageModelV3({
      doGenerate: async () => {
        throw error
      },
    })
    const backup = new MockLanguageModelV3()
    await expect(
      wrapLanguageModel({ model: primary, middleware: backupMiddleware(backup) }).doGenerate({ prompt: [] }),
    ).rejects.toBe(error)
    expect(backup.doGenerateCalls).toHaveLength(0)
  })
  it("does not retry partial streams", async () => {
    const primary = new MockLanguageModelV3({
      doStream: async () => ({
        stream: new ReadableStream({
          start(c) {
            c.error(Object.assign(Error("late"), { status: 503 }))
          },
        }),
      }),
    })
    const backup = new MockLanguageModelV3()
    const result = await wrapLanguageModel({ model: primary, middleware: backupMiddleware(backup) }).doStream(
      { prompt: [] },
    )
    await expect(result.stream.getReader().read()).rejects.toThrow("late")
    expect(backup.doStreamCalls).toHaveLength(0)
  })
  it("holds unknown costs, counts backups and warns before overspend", () => {
    const line: UsageLine = {
      stage: "editorial",
      model: "gpt-4o",
      state: "completed",
      estimatedUsd: 0.7,
      reservedUsd: 0.15,
    }
    const rows = [line, { ...line, estimatedUsd: null, state: "failed", fallbackFrom: "other" }]
    const result = usageSummary(rows, 1)
    expect(result.held).toBe(0.15)
    expect(result.remaining).toBeCloseTo(0.15)
    expect(result.warning).toContain("80%")
    expect(result.failed).toBe(1)
    expect(result.backups).toBe(1)
    expect(usageSummary(rows, null).remaining).toBeNull()
    expect(usageSummary(rows, 0.5).remaining).toBe(0)
  })
})

import { internalUsageMiddleware, withInternalUsage } from "@/lib/analysis/internal-usage"
const ledger = vi.hoisted(() => vi.fn())
vi.mock("@/lib/prisma", () => ({ prisma: { $executeRaw: ledger } }))
it("charges the backup separately and prevents failover when its reserve is refused", async () => {
  const primary = new MockLanguageModelV3({
    modelId: "gemini-2.5-flash",
    doGenerate: async () => {
      throw Object.assign(Error("busy"), { statusCode: 503 })
    },
  })
  const backup = new MockLanguageModelV3({
    modelId: "gpt-4o",
    doGenerate: async () =>
      ({ usage: { inputTokens: { total: 1000 }, outputTokens: { total: 100 } } }) as never,
  })
  const model = wrapLanguageModel({
    model: primary,
    middleware: [
      backupMiddleware(wrapLanguageModel({ model: backup, middleware: internalUsageMiddleware })),
      internalUsageMiddleware,
    ],
  })
  const run = () => withInternalUsage("test", "analysis", () => model.doGenerate({ prompt: [] }))
  ledger.mockResolvedValueOnce(1).mockResolvedValueOnce(1).mockResolvedValueOnce(0)
  await expect(run()).rejects.toThrow("бюджета")
  expect(backup.doGenerateCalls).toHaveLength(0)
  ledger.mockReset().mockResolvedValue(1)
  await run()
  const entries = ledger.mock.calls
    .map((args) =>
      args.find((v) => typeof v === "string" && v.startsWith("{") && v.includes('"estimatedUsd"')),
    )
    .filter(Boolean)
    .map((s) => JSON.parse(s))
  expect(entries.map((x) => x.state)).toEqual(["reserved", "failed", "reserved", "completed"])
  expect(entries[3]).toMatchObject({
    model: "gpt-4o",
    fallbackFrom: "gemini-2.5-flash",
    estimatedUsd: 0.0035,
  })
  expect(backup.doGenerateCalls).toHaveLength(1)
})
