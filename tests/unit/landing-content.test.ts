import { it, expect, vi } from "vitest"
import { readHtml, recommend, compare, inspectLanding, enrich } from "@/lib/search/content"
import { opportunities, type Snapshot } from "@/lib/search/stats"
const url = "https://kaligeo.by/"
const page = (extra = "") =>
  "<title>Тарифы</title><main><h1>Стоимость</h1><p>Доступные условия оплаты и правила продления для владельца сайта и его сотрудников.</p>" +
  extra +
  "</main>"
const fetchPage = vi.hoisted(() => vi.fn())
vi.mock("@/lib/analysis/public-page-fetch", () => ({ fetchPublicPage: fetchPage }))
it("ignores hidden claims, unrelated changes, old evidence and unavailable responses", () => {
  const a = readHtml(
    url,
    page(
      "<script>30 BYN</script><nav>30 BYN</nav><div hidden>30 BYN</div><p>Примерно через час статья-кейс будет доступна.</p>",
    ),
    "30 BYN",
  )
  expect(a.found?.phrase).toBeUndefined()
  expect(recommend(a, "как выбрать").check).toBe("example")
  expect(recommend(a, "цена").check).toBe("price")
  const b = readHtml(url, page("<p>От 30 BYN в месяц</p>"), "30 BYN")
  expect(compare(a, b, "phrase")).toContain("Новый признак")
  expect(compare(a, b, "example")).toContain("не найден")
  expect(compare(b, b, "phrase")).toContain("без изменений")
  expect(compare(b, readHtml(url, page("<p>30 BYN за месяц</p>"), "30 BYN"), "phrase")).toContain(
    "уже присутствовал",
  )
  expect(compare(a, readHtml(url, ""), "price")).toContain("Нет сопоставимых")
  expect(recommend(b, "цена").check).toBeUndefined()
})
it("restricts targets and respects robots", async () => {
  for (const u of ["http://localhost", url + "my/search", url + "orders?token=x", url + "#link"])
    expect((await inspectLanding(u, url)).hash).toBeUndefined()
  expect(fetchPage).not.toHaveBeenCalled()
  fetchPage.mockResolvedValueOnce({ status: 200, body: "User-agent: *\nDisallow: /" })
  expect((await inspectLanding(url, url)).unavailable).toContain("robots")
  expect(fetchPage).toHaveBeenCalledTimes(1)
})
it("deduplicates page checks and compares snapshots", async () => {
  fetchPage
    .mockClear()
    .mockImplementation(async (u: string) => ({
      status: 200,
      body: u.endsWith("robots.txt") ? "" : page(),
      url: u,
      headers: { "content-type": "text/html" },
    }))
  const s: Snapshot = {
    start: "2026-11-19",
    end: "2026-12-16",
    rows: ["цена", "как выбрать"].map((query) => ({
      query,
      page: url,
      impressions: 13,
      clicks: 0,
      position: 11.2,
    })),
  }
  await enrich(s, url)
  expect(fetchPage).toHaveBeenCalledTimes(2)
  expect(opportunities(s)[0].action).toContain("валютой")
  await enrich(s, url, structuredClone(s))
  expect(s.rows[1].review?.change).toContain("не изменились")
})
