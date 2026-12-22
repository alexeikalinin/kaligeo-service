import { it, expect } from "vitest"
import { createHash } from "node:crypto"
import { research, publicationSections, targets, type Panel } from "@/lib/analysis/external-publications"
const url = "https://review.example/guide"
const site = "https://store.example/"
const names = ["MarketCo", "OtherShop"]
const client = "Store"
const hash = (s: string) => createHash("sha256").update(s).digest("hex")
const query = "Где заказать доставку продуктов?"
function panel(
  link = url,
  origin = "provider_citation",
  response = "MarketCo предлагает доставку продуктов вечером в тот же день.[1]",
) {
  const row = { id: "r", platform: "PERPLEXITY", createdAt: new Date(), response, query }
  const sourceEvidence = {
    nativeStatus: "available",
    links: [{ url: link, origin }],
    responseMetadata: { completionStatus: "normal", truncated: false },
  }
  return {
    id: "a",
    queryResults: [row],
    analysisSnapshot: {
      questionCards: [{ decision: "accept", measurementIntent: "recommendation", query }],
      answerProvenance: {
        r: {
          version: "answer-measurement-v1",
          jobId: "a",
          answerId: "r",
          platform: row.platform,
          query,
          responseHash: hash(response),
          trial: 0,
          runKey: "audit",
          observedAt: row.createdAt.toISOString(),
          requestContract: {
            panelHash: hash(JSON.stringify([query])),
            surfaces: [{ platform: row.platform }],
          },
          sourceEvidence,
        },
      },
    },
  }
}
const read = async () => ({
  at: new Date().toISOString(),
  hash: "abc",
  lines: ["MarketCo выполняет доставку заказов по городу в вечернее время."],
})
const check = (job: Panel) => research(job, site, names, client, read)
it("ties a publication to the cited claim and suggests a reproducible delivery comparison", async () => {
  const job = panel(),
    result = await check(job)
  expect(result.items[0].action).toContain("расчёт доставки")
  expect(publicationSections(job, result, client)[0].lines).toContain(url)
  job.queryResults[0].response += " !"
  expect(publicationSections(job, result, client)[0].id).toBe("publication-limit")
})
it("excludes unbound, unnumbered, ambiguous and first-party sources", () => {
  for (const job of [
    panel(url, "text_url"),
    panel(site + "blog"),
    panel("https://blog.marketco.com/post"),
    panel(url + "?token=1"),
    panel(url, "provider_citation", "MarketCo предлагает доставку продуктов вечером в тот же день."),
    panel(url, "provider_citation", "MarketCo и OtherShop предлагают доставку продуктов вечером.[1]"),
  ])
    expect(targets(job, site, names, client)).toEqual([])
})
it("does not treat an inaccessible or unrelated publication as evidence", async () => {
  for (const lines of [[], ["MarketCo предлагает покупателям бонусные карты и купоны на скидку."]]) {
    const r = await research(panel(), site, names, client, async () =>
      lines.length ? { ...(await read()), lines } : undefined,
    )
    expect(r.items).toHaveLength(0)
  }
})
it("distinguishes a vanished citation from no source data in a later period", async () => {
  const prev = panel(),
    result = await check(prev)
  Object.assign(prev.analysisSnapshot, { analysisStages: { editorial: { value: { publications: result } } } })
  expect(publicationSections(prev, result, client, prev)[0].lines.join(" ")).toContain("В обоих замерах")
  const now = panel("https://example.org/new")
  expect(
    publicationSections(now, await check(now), client, prev).some((s) => s.id === "publication-lost"),
  ).toBe(true)
  const unknown = panel(url, "text_url")
  expect(publicationSections(unknown, await check(unknown), client, prev)[0].id).toBe("publication-limit")
})
