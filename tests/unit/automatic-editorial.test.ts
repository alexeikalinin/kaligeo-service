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
    expect(monthlyCheck({ ...page, fullCopyFound: true }, prior)).toContain("весь предложенный")
    expect(editorialOf({ analysisStages: { editorial: { value: prior } } })).toBe(prior)
    expect(editorialOf(null)).toBeUndefined()
  })
})

import { localPages } from "../../lib/analysis/automatic-editorial"
import { scopeFor, schedule, itemsOf, summaryOf } from "../../lib/report/editorial"
describe("paid page plans", () => {
  it.each([
    ["BASIC", "MONITOR_START", 5, 3, 30],
    ["STANDARD", "MONITOR_PRO", 15, 5, 60],
    ["ADVANCED", "MONITOR_AGENT", 40, 10, 90],
  ] as const)("keeps %s in sync with %s", (tier, sub, pages, peers, days) => {
    expect(scopeFor(tier)).toEqual({ pages, peers, days })
    expect(scopeFor(sub)).toEqual(scopeFor(tier))
    const rows: Editorial[] = Array.from({ length: pages }, () => ({ version: 1, weight: 1 }))
    schedule(rows, url, new Date("2026-12-21T12:00Z"), days)
    expect(rows.at(-1)?.timing).toContain(String(days))
    expect(rows[0].due).toBe("2026-12-28")
  })
  it("excludes unrelated, duplicate and private URLs", () => {
    expect(
      localPages(new URL(url), [
        "#home",
        "/services",
        "/services#prices",
        "/privacy.html",
        "/cart",
        "/checkout",
        "/file.png",
        "https://user@site.by/unsafe",
        "https://external.com",
        "?token=a",
        "/статья",
      ]),
    ).toEqual([url + "services", new URL("/статья", url).href])
  })
  it("puts lost mentions before coverage gaps", () => {
    const rows: Editorial[] = [
      { version: 1, weight: 0.9 },
      { version: 1, weight: 10.1 },
    ]
    schedule(rows, url, new Date(), 30)
    expect(rows[0].priority).toBe("Срочно")
    expect(itemsOf(rows[0])).toHaveLength(1)
    expect(
      summaryOf({ ...rows[0], plan: { pages: 3, days: 30, peers: 3, compared: 1, reviewed: 2 } }),
    ).toContain("Тексты 0/3")
  })
})
