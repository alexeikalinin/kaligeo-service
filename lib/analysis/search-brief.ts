import { prisma } from "../prisma"
import { originOf, opportunities, type Snapshot } from "../search/stats"
import type { RepeatPanel } from "./paid-series"
export function pairedOpportunities(data: Snapshot, panel: RepeatPanel) {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
  return opportunities(data)
    .flatMap((r) => {
      const same = panel.cells.filter((c) => c.complete && norm(c.query) === norm(r.query))
      if (!same.length) return []
      const count = same.reduce((s, c) => s + c.count, 0),
        hits = same.reduce((s, c) => s + c.hits, 0)
      return [
        "«" +
          r.query +
          "» · " +
          r.impressions +
          " показов, " +
          r.clicks +
          " переходов. В ответах ИИ на тот же вопрос бренд назван " +
          hits +
          " из " +
          count +
          " раз. " +
          r.action,
      ]
    })
    .slice(0, 3)
}
export async function searchBrief(
  job: { clientId: string | null; websiteUrl: string; market: string },
  panel: RepeatPanel,
) {
  if (!job.clientId) return []
  const records = await prisma.searchConnection.findMany({
    where: {
      clientId: job.clientId,
      market: job.market,
      site: originOf(job.websiteUrl),
      provider: { in: ["google", "yandex"] },
    },
    select: { snapshot: true, provider: true },
  })
  return records.flatMap((x) => {
    const s = x.snapshot as unknown as Snapshot
    if (s.manual || !Array.isArray(s.rows)) return []
    const lines = pairedOpportunities(s, panel)
    return lines.length
      ? [
          {
            id: "search-" + x.provider,
            title:
              (x.provider === "google" ? "Google Search Console" : "Яндекс Вебмастер") +
              " · " +
              s.start +
              " — " +
              s.end,
            lines,
          },
        ]
      : []
  })
}
