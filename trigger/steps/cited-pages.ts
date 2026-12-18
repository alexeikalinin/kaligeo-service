import { fetchPublicPage } from "../../lib/analysis/public-page-fetch"
import { citedHeading } from "../../lib/report/cited-heading"
import type { DecisionBrief } from "../../lib/report/decision-brief"
export async function inspectCitedPages(brief: DecisionBrief) {
  const urls =
    brief.candidates?.map((r) => r.url) ??
    brief.sections.find((s) => s.id === "source-pages")?.lines.filter((l) => /^https:\/\/\S+$/.test(l)) ??
    []
  const checked = new Date().toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" })
  const seen = new Set<string>()
  const selected = urls
    .filter((url) => {
      try {
        const u = new URL(url),
          host = u.hostname.replace(/^www\./, "")
        if (
          u.protocol !== "https:" ||
          u.username ||
          u.password ||
          u.search ||
          u.hash ||
          u.port ||
          seen.has(host)
        )
          return false
        seen.add(host)
        return true
      } catch {
        return false
      }
    })
    .slice(0, brief.candidates ? 5 : 3)
  const found = await Promise.all(
    selected.map(async (url) => {
      try {
        const u = new URL(url)
        const page = await fetchPublicPage(url, 1500000, { allowedOrigin: u.origin })
        if (page.status === 200 && page.url === url && /text\/html/i.test(page.headers["content-type"] ?? ""))
          return citedHeading(url, page.body, checked)
      } catch {
        return
      }
    }),
  )
  return found.filter((v) => !!v)
}
