import { it, expect } from "vitest"
import { advancedPlan, rankNeeds, bestHeading } from "@/lib/report/advanced-plan"
import { pageWork } from "@/lib/report/page-work"
const sample = {
  query: "Где заказать перевод документов?",
  need: "Перевод документов",
  entity: "e",
  audience: "a",
  hits: 1,
  total: 9,
}
it.each([
  ["Где заказать перевод документов?", "Перевод документов выполняется после проверки оригиналов."],
  ["Как выбрать курс фотографии для начинающих?", "Курс фотографии для начинающих включает четыре занятия."],
  [
    "Where can I book a private sailing lesson?",
    "Every private sailing lesson starts with a safety briefing.",
  ],
  ["Кто поставляет насосы для очистки воды?", "Промышленные насосы для очистки воды доступны под заказ."],
])("uses first-party evidence for %s", (query, text) => {
  const work = pageWork(
    "https://example.org",
    [{ url: "https://example.org/offers", text }],
    [{ ...sample, query, need: query }],
    3,
  )
  expect(work).toHaveLength(1)
  expect(work[0].lines[4]).toContain(text)
  expect(work[0].lines.join(" ")).not.toMatch(/Xbox|GamePark|Минске|BYN/i)
})
it("reprioritizes only topics matched to declared ratings and keeps audiences distinct", () => {
  const items = [
    sample,
    { ...sample, need: "Оценка недвижимости", hits: 3 },
    { ...sample, audience: "b", hits: 8 },
  ]
  expect(rankNeeds(items)).toHaveLength(3)
  expect(rankNeeds(items)[0].need).toBe(sample.need)
  expect(rankNeeds(items, [{ topic: "Недвижимости", importance: 5, margin: 5 }])[0].need).toBe(
    "Оценка недвижимости",
  )
  expect(rankNeeds(items, [{ topic: "Мебель", importance: 5 }])[0].input).toBeUndefined()
})
it("does not invent copy, economics, rivals or a page when no source was observed", () => {
  const result = advancedPlan([sample], [], [], [], [])
  expect(result.map((r) => r.id)).toEqual(["economics", "landing-0"])
  expect(result[0].lines.join(" ")).toContain("не использованы")
  expect(advancedPlan([{ ...sample, hits: 9 }], [], [], [], [])).toEqual([])
})
it("skips a cart popup and matches the actual topic", () => {
  expect(
    bestHeading(
      {
        url: "https://example.org",
        checked: "today",
        heading: "Товар в корзине!",
        topics: ["Товар в корзине!", "Курсы английского", "Перевод документов"],
      },
      sample.query,
    ),
  ).toBe("Перевод документов")
})
it("does not turn a warranty clause into a purchase recommendation", () => {
  expect(
    pageWork(
      "https://example.org",
      [
        {
          url: "https://example.org/terms",
          text: "Гарантия на аксессуары для Nintendo действует от 6 месяцев.",
        },
      ],
      [{ ...sample, query: "Где купить аксессуары Nintendo?" }],
      3,
    ),
  ).toEqual([])
})
it("requires the actual requested purchase condition", () => {
  expect(
    pageWork(
      "https://example.org",
      [{ url: "https://example.org/item", text: "Магазин предлагает игровые приставки с аксессуарами." }],
      [{ ...sample, query: "Где купить игровые приставки в рассрочку?" }],
      3,
    ),
  ).toEqual([])
})
