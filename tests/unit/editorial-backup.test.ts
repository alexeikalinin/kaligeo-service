import { it, expect, vi } from "vitest"
const calls = vi.hoisted(() => ({ primary: vi.fn(), backup: vi.fn(), capture: vi.fn(), blocked: false }))
vi.mock("openai", () => ({ default: class {} }))
vi.mock("@/lib/ai-clients/openai", () => ({
  openaiClient: { isConfigured: () => true, queryMeasured: calls.backup },
}))
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    static APIError = class extends Error {}
    messages = { create: calls.primary }
  },
}))
vi.mock("@/lib/analysis/ai-meter", () => ({
  captureAiUsage: calls.capture,
  meteredAiCall: async (_p: string, _m: string, _n: number, fn: () => Promise<unknown>) => {
    if (calls.blocked) throw Error("budget")
    return fn()
  },
}))
import Anthropic from "@anthropic-ai/sdk"
import { generateEditorialResponse } from "@/lib/ai-clients/anthropic"
it("honors the audit budget and pauses rejected requests without replacing survey measurements", async () => {
  vi.stubEnv("EDITORIAL_PRIMARY", "claude")
  vi.stubEnv("ANTHROPIC_API_KEY", "test")
  calls.blocked = true
  await expect(generateEditorialResponse("page", "system", {})).rejects.toThrow("budget")
  expect(calls.backup).not.toHaveBeenCalled()
  calls.blocked = false
  calls.primary.mockRejectedValue(
    Object.assign(Object.create(Anthropic.APIError.prototype), {
      message: "Your credit balance is too low",
      status: 400,
    }),
  )
  calls.backup.mockResolvedValue({ response: "ok" })
  for (let i = 0; i < 2; i++)
    expect((await generateEditorialResponse("page", "system", {})).response).toBe("ok")
  expect(calls.capture).toHaveBeenCalledWith({ estimatedUsd: 0 })
  expect(calls.primary).toHaveBeenCalledTimes(1)
  expect(calls.backup).toHaveBeenCalledTimes(2)
  vi.unstubAllEnvs()
})

it("uses OpenAI directly by default without polling Claude", async () => {
  vi.stubEnv("EDITORIAL_PRIMARY", "openai")
  calls.primary.mockClear()
  calls.backup.mockResolvedValue({ response: "ok" })
  expect((await generateEditorialResponse("page", "system", {})).response).toBe("ok")
  expect(calls.primary).not.toHaveBeenCalled()
  vi.unstubAllEnvs()
})
