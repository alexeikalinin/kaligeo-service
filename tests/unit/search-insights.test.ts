import { expect, it } from "vitest"
import { opportunities } from "@/lib/search/stats"
const advice = (impressions: number, clicks: number, query = "цена аудита") =>
  opportunities({
    start: "2026-11-01",
    end: "2026-11-28",
    rows: [{ query, impressions, clicks }],
    previous: { start: "2026-10-04", end: "2026-10-31", rows: [{ query, impressions: 200, clicks: 20 }] },
  })[0].action
it("separates volume, click rate, intent and weak evidence", () => {
  expect(advice(100, 10)).toContain("индексацию")
  expect(advice(200, 10)).toContain("цену")
  expect(advice(200, 0, "как проверить сайт")).toContain("пример")
  expect(advice(150, 2, "сравнение сервисов")).toContain("таблицу")
  expect(advice(5, 0)).toContain("Мало показов")
  expect(advice(200, 25)).toContain("Сохраните")
})
it("ties the intervention to measured traffic and distinguishes ratings from prices", () => {
  expect(advice(180, 9)).toContain("около 18 кликов")
  expect(advice(180, 9)).toContain("CTR -5 п. п.")
  expect(advice(180, 9, "оценка сайта")).not.toContain("Покажите цену")
})
it("checks intent even for small samples without assuming a CTR problem", () => {
  expect(advice(13, 0, "как попасть в ответы нейросетей")).toContain("проверяемый пример")
  expect(advice(8, 0, "τι είναι geo")).toContain("рынок")
})
