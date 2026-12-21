import { beforeEach, describe, it, vi, expect } from "vitest"
import type { AuditJob } from "@prisma/client"
import { automaticEditorial } from "@/lib/analysis/automatic-editorial"
import { itemsOf } from "@/lib/report/editorial"

const fixture = vi.hoisted(() => ({ calls: [] as string[], blocked: false, thin: false }))
vi.mock("@/lib/prisma", () => ({
  prisma: { auditJob: { findUniqueOrThrow: async () => ({}), findFirst: async () => null } },
}))
vi.mock("@/lib/analysis/stage-cache", () => ({
  analysisFingerprint: () => "",
  cachedAnalysisStage: async (_id: string, _stage: string, _key: string, fn: () => Promise<unknown>) => fn(),
}))
vi.mock("@/lib/ai-clients/perplexity", () => ({ perplexityClient: { isConfigured: () => false } }))
vi.mock("@/lib/search/editor", () => ({
  sample: async (url: string, _site: string, _phrase?: string, links?: string[]) => {
    if (fixture.blocked) throw Error("blocked")
    if (!fixture.thin) links?.push("/a", "/a#x", "/b", "/c", "/d", "/e", "/f", "/g")
    return { url, hash: url, lines: [url] }
  },
  analyse: async ([doc, ...peers]: { url: string }[]) => {
    const retry = fixture.calls.includes(doc.url)
    fixture.calls.push(doc.url)
    if (doc.url.endsWith("/a") && !retry) throw Error("temporary")
    return { draft: { url: doc.url, heading: doc.url, copy: doc.url, faq: "ok", peers } }
  },
}))
const job = {
  id: "test",
  tier: "ADVANCED",
  websiteUrl: "https://site.by/",
  competitors: ["one.org", "two.org", "three.org", "four.org", "five.org"],
  paidAt: new Date(),
} as AuditJob
describe("paid page pipeline", () => {
  beforeEach(() => {
    fixture.calls = []
    fixture.blocked = false
    fixture.thin = false
  })
  it.each(["ADVANCED", "MONITOR_AGENT"])("retries only the failed block for %s", async (tier) => {
    const result = await automaticEditorial({ ...job, tier } as AuditJob, [])
    expect(result?.plan).toMatchObject({ reviewed: 7, compared: 5 })
    expect(itemsOf(result!)).toHaveLength(7)
    expect(fixture.calls).toHaveLength(8)
    expect(fixture.calls.at(-1)).toBe("https://site.by/a")
  })
  it("does not pad the plan with duplicates", async () => {
    fixture.thin = true
    const result = await automaticEditorial(job, [])
    expect(result?.plan?.reviewed).toBe(1)
    expect(itemsOf(result!)).toHaveLength(1)
    expect(result?.note).toContain("меньше")
  })
  it("skips generation for unreadable HTML", async () => {
    fixture.blocked = true
    expect((await automaticEditorial(job, []))?.draft).toBeUndefined()
    expect(fixture.calls).toHaveLength(0)
  })
})
