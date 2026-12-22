import { it, expect } from "vitest"
import { peerSignals, peerCounts } from "@/lib/report/peer-evidence"
import { compareAnswer, measurementExample } from "@/lib/search/compare-answer"
const query = "Где заказать доставку мебели?"
const url = "https://shop.example/"
const response = "Shop предлагает доставку мебели прямо в квартиру и самовывоз со склада."
const row = { query, platform: "A", response }
const doc = {
  url,
  hash: "test",
  lines: ["Большие скидки", "Оформить доставку можно до квартиры или забрать заказ со склада."],
}
const own = {
  url: "https://test.by/",
  hash: "own",
  lines: ["В каталоге можно заказать мебель для кухни и столовой."],
}
const signals = peerSignals(query, [row], ["Shop"], [url], "Test")
it("links exact evidence to one question, company and domain", () => {
  const c = compareAnswer([own, doc], signals, query)!
  expect(c.quote).toBe(doc.lines[1])
  expect(c.ownQuote).toBe(own.lines[0])
  expect(c.hypothesis).toContain("не найден")
  expect(c.action).toContain("района")
  expect(c.verify).toContain("корзиной")
  expect(peerCounts(c, query, [row], [{ ...row, response: "Другая компания" }])).toContain("0/1 → 1/1")
  expect(peerCounts(c, query, [row], [{ ...row, platform: "B" }])).not.toContain("→")
  expect(peerCounts(c, query, [{ ...row, response: "Shop" }])).toBeUndefined()
  expect(
    compareAnswer([own, { ...doc, url: "https://another.example/" }], signals, query)?.quote,
  ).toBeUndefined()
})
it("does not mistake existing evidence for a missing service or repeat the deployed change", () => {
  const c = compareAnswer(
    [{ ...own, lines: doc.lines }, doc],
    signals,
    query,
    "В обновлённом HTML найден фрагмент прошлого текста.",
  )!
  expect(c.hypothesis).toContain("уже затронута")
  expect(c.action).toContain("не дублируйте")
})
it.each([
  "Workshop предлагает доставку",
  "Не рекомендую Shop для доставки",
  "Shop или Other предлагает доставку",
  "Shop",
  "Shop — доставка отсутствует",
])("rejects ambiguous or negative examples: %s", (response) => {
  const found = peerSignals(query, [{ ...row, response }], ["Shop"], [url], "Test")
  expect(compareAnswer([own, doc], found, query)).toBeUndefined()
})
it("ignores another question, the client's own name and unrelated list items", () => {
  expect(peerSignals("Иная тема", [row], ["Shop"], [url], "Test")).toEqual([])
  expect(peerSignals(query, [row], ["Shop"], [], "Shop")).toEqual([])
  expect(
    compareAnswer(
      [own, doc],
      peerSignals(query, [{ ...row, response: "Shop\nOther предлагает доставку" }], ["Shop"], [url], "Test"),
      query,
    ),
  ).toBeUndefined()
})
it("keeps a claim about social monitoring separate from evidence of AI visibility", () => {
  const query = "Где проверить упоминания в ответах нейросетей?"
  const rows = [
    { ...row, query, response: "Shop предоставляет уведомления о публикациях в социальных сетях и блогах." },
  ]
  const ownAI = { ...own, lines: ["Проверяем, как ChatGPT и другие нейросети упоминают бизнес."] }
  const review = compareAnswer([ownAI, doc], peerSignals(query, rows, ["Shop"], [url], "Test"), query)
  expect(review?.quote).toBeUndefined()
  expect(review?.hypothesis).toContain("не подтверждает")
})
it("does not turn a comparison of two named companies into one company's benefit", () => {
  expect(
    peerSignals(
      query,
      [{ ...row, response: "Shop и Store предлагают доставку до двери." }],
      ["Store", "Shop"],
      [url],
      "Test",
    ),
  ).toEqual([])
})

it("keeps measurement examples illustrative, rotates follow-ups and skips unrelated services", () => {
  const review = compareAnswer([own, doc], signals, query)!
  expect(measurementExample(review, query)).toBeUndefined()
  const metric = { ...review, ownQuote: "Как нейросети упоминают бренд" }
  const q = "Как проверить упоминания бренда в ответах нейросетей?"
  const first = measurementExample(metric, q)!
  expect(first.copy).toContain("Условный пример")
  expect(measurementExample(metric, q, first.heading)?.copy).toContain("сверьте вопрос")
  expect(measurementExample({ ...metric, signal: { ...metric.signal, excerpt: "Мониторинг соцсетей" } }, q)?.copy).toContain("соцсети")
})
