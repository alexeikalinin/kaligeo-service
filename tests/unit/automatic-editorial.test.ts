import { describe, expect, it, vi } from "vitest"
import type { AuditJob } from "@prisma/client"
import { automaticEditorial, monthlyCheck, selectPeers } from "../../lib/analysis/automatic-editorial"
import { editorialOf, type Editorial } from "../../lib/report/editorial"

vi.mock("../../lib/analysis/stage-cache", () => ({
  analysisFingerprint: () => "id",
  cachedAnalysisStage: vi.fn(async () => "ran"),
}))
vi.mock("../../lib/ai-clients/perplexity", () => ({}))
vi.mock("../../lib/prisma", () => ({}))
vi.mock("../../lib/search/editor", () => ({}))
const url = "https://site.by/"
describe("automatic editorial", () => {
  it.each(["BASIC", "STANDARD", "ADVANCED", "MONITOR_START", "MONITOR_PRO", "MONITOR_AGENT"])(
    "enables %s",
    async (tier) => {
      const job = {
        tier,
        ...(tier.startsWith("MONITOR") ? { subscriptionId: "subscription" } : { paidAt: new Date() }),
      } as AuditJob
      expect(await automaticEditorial(job, [])).toBe("ran")
      expect(await automaticEditorial(job, [], true)).toBeUndefined()
      expect(await automaticEditorial({ ...job, source: "trial" }, [])).toBeUndefined()
      expect(await automaticEditorial({ ...job, subscriptionId: null, paidAt: null }, [])).toBeUndefined()
    },
  )
  it("deduplicates domains and restricts citations to named alternatives", () => {
    expect(
      selectPeers(
        url,
        [
          "shop.site.by",
          "site.by",
          "brand-one",
          "www.peer.org/prices",
          "peer.org",
          "https://user@unsafe.org",
          "peer.net/?secret=foo",
        ],
        ["https://brandone.com/about", "https://news.org/brandone"],
      ),
    ).toEqual(["https://www.peer.org/prices", "https://brandone.com/about"])
  })
  it("distinguishes publication signals from page changes", () => {
    const prior = { version: 1, draft: { url, hash: "old" } } as Editorial
    const page = { url, hash: "new", lines: [] }
    expect(monthlyCheck(page, undefined)).toContain("Нет сопоставимого")
    expect(monthlyCheck({ ...page, url: url + "about" }, prior)).toContain("Нет сопоставимого")
    expect(monthlyCheck({ ...page, hash: "old", previousFound: true }, prior)).toContain("не изменились")
    expect(monthlyCheck(page, prior)).toContain("не найдено")
    expect(monthlyCheck({ ...page, previousFound: true }, prior)).toContain("найден фрагмент")
    expect(editorialOf({ analysisStages: { editorial: { value: prior } } })).toBe(prior)
    expect(editorialOf(null)).toBeUndefined()
  })
})
