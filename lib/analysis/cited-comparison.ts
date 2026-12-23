import { sample } from "../search/editor"
import type { RepeatPanel } from "./paid-series"
import { depth } from "./paid-series"

const words = (s: string) =>
  new Set(
    (s.toLowerCase().match(/[\p{L}\d]+/gu) ?? [])
      .filter(
        (w) =>
          w.length >= 4 &&
          ![
            "можно",
            "какие",
            "минске",
            "беларуси",
            "магазин",
            "купить",
            "заказать",
            "лучше",
            "компании",
          ].includes(w),
      )
      .map((w) => w.slice(0, 5)),
  )
const traits: [string, RegExp, string][] = [
  ["Цена", /\d[\d .,]*\s*(?:byn|руб|₽|р\.)/i, "Укажите цену, комплектацию и дату обновления вместе."],
  ["Гарантия", /гаранти.{0,25}\d|\d.{0,20}гаранти/i, "Приведите срок гарантии и условия обращения."],
  [
    "Доставка",
    /достав.{0,32}(?:дн|час|бесплат|\d)/i,
    "Опишите сроки и стоимость получения для конкретного города.",
  ],
  ["Наличие", /в наличии|нет в наличии|под заказ/i, "Покажите наличие по точкам и способ его проверить."],
  [
    "Пример",
    /результат|кейс|пример расч[её]та/i,
    "Опубликуйте пример решения с исходными данными и ограничениями.",
  ],
]
export type Comparison = {
  url: string
  query: string
  quote: string
  criterion: string
  action: string
  count: number
}
export async function inspectSources(panel: RepeatPanel, site: string, tier: string, own: string[]) {
  const domain = (raw: string) => new URL(raw).hostname.replace(/^www\./, "")
  const base = domain(site),
    quota = depth(tier)
  const seen = new Map<string, number>(),
    list = panel.sources
      .filter((s) => {
        const h = domain(s.url)
        if (
          h === base ||
          h.endsWith("." + base) ||
          base.endsWith("." + h) ||
          (!seen.has(h) && seen.size >= quota.peers) ||
          (seen.get(h) ?? 0) >= 5
        )
          return false
        if (
          /\/(?:cart|checkout|account|private|delete|reset|profile|callback|dashboard|payment|unsubscribe)(?:[/.]|$)/i.test(
            new URL(s.url).pathname,
          )
        )
          return false
        seen.set(h, (seen.get(h) ?? 0) + 1)
        return true
      })
      .slice(0, quota.trials === 2 ? 6 : quota.trials === 3 ? 20 : 50)
  const comparisons: Comparison[] = []
  const until = Date.now() + 95000
  for (let i = 0; i < list.length && Date.now() < until; i += 3) {
    const batch = await Promise.all(
      list.slice(i, i + 3).map(async (s) => {
        const doc = await sample(s.url, new URL(s.url).origin).catch(() => null)
        if (!doc || !s.query) return
        const q = words(s.query)
        if (!doc.lines.some((l) => [...words(l)].some((w) => q.has(w)))) return
        const options = traits.flatMap(([criterion, re, action]) => {
          const quote = doc.lines.find(
            (l) =>
              (criterion !== "Цена" || !/достав|минск.{1,14}(бесплатно|сегодня)/i.test(l)) &&
              re.test(l) &&
              l.length >= 15 &&
              l.length <= 210 &&
              !/@|\+\d{3}|https?:/.test(l),
          )
          if (!quote) return []
          const covered = own.some((l) => re.test(l))
          return [
            {
              ...s,
              query: s.query!,
              quote,
              criterion,
              covered,
              action: covered
                ? "В выборке сайта этот признак тоже есть. Проверьте, легко ли найти его на нужной странице."
                : own.length
                  ? "В изученных фрагментах сайта такой признак не найден. " + action
                  : "Сверьте со своей страницей. " + action,
            },
          ]
        })
        return options.sort((a, b) => Number(a.covered) - Number(b.covered))[0]
      }),
    )
    for (const r of batch) if (r) comparisons.push(r)
  }
  return comparisons
}
