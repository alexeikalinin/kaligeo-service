import { afterEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn().mockResolvedValue(true) }))
import { POST } from "@/app/api/tools/domain-check/route"
afterEach(() => vi.unstubAllGlobals())
const request = (url: unknown) => new NextRequest("https://local.test/api/tools/domain-check", { method: "POST", body: JSON.stringify({ url }) })
it("keeps missing robots separate from network failures and never invents an AI score", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/robots.txt") || url.endsWith("/llms.txt")) return new Response("", { status: 404 })
    return new Response('<title>Site</title><h1>Welcome</h1>')
  }))
  const response = await POST(request("https://example.com/path"))
  const data = await response.json()
  expect(data.score).toBeNull()
  expect(data.url).toBe("https://example.com")
  expect(data.checks.find((c: { id: string }) => c.id === "robots").passed).toBe(true)
  expect(data.checks.find((c: { id: string }) => c.id === "llms").impact).toBe("low")
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
  const failed = await (await POST(request("example.com"))).json()
  expect(failed.checks.every((c: { passed: unknown }) => c.passed === null)).toBe(true)
})
it("rejects non-string URL input without throwing", async () => {
  expect((await POST(request({}))).status).toBe(400)
})
