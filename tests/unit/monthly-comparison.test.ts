import { it, expect } from "vitest"
import { pairMonthlyAnswers, monthlyDetails, movement } from "@/lib/report/monthly-comparison"
import { mentionDelta } from "@/lib/analysis/mention-delta"
const previous = ["A", "B"].map((platform, i) => ({
  query: "Как выбрать поставщика?",
  platform,
  response: i ? "Другой" : "Лепесток",
}))
const group = {
  card: { query: previous[0].query, need: "Цветы", mentionRule: { names: ["Лепесток"] } },
  answers: previous.map((row, i) => ({ ...row, response: previous[1 - i].response })),
}
it("keeps gains and losses with unchanged totals", () => {
  const pairs = pairMonthlyAnswers([group], previous, 2)!
  expect(movement(pairs, "all")).toMatchObject({ before: 1, after: 1, gains: 1, losses: 1 })
  expect(monthlyDetails(pairs, "MONITOR_START", [], []).sections[0].lines[0]).toContain(
    "состав ответов изменился",
  )
})
it("does not interpret missing, empty, duplicated or unpaired answers as absence", () => {
  for (const bad of [
    [previous[0]],
    [previous[0], previous[0]],
    [previous[0], { ...previous[1], response: " " }],
    [previous[0], { ...previous[1], platform: "C" }],
  ]) {
    expect(pairMonthlyAnswers([group], bad, 2)).toBeNull()
  }
  expect(pairMonthlyAnswers([{ ...group, answers: [previous[0], previous[0]] }], previous, 2)).toBeNull()
})
it("uses exact matched counts and symmetric rounding", () => {
  const rate = (numerator: number, denominator = 168) => ({ numerator, denominator })
  expect(mentionDelta(rate(23), rate(39))).toBe(9.5)
  expect(mentionDelta(rate(39), rate(23))).toBe(-9.5)
  expect(mentionDelta(rate(23), rate(23, 169))).toBeNull()
  expect(mentionDelta(rate(0, 0), rate(0, 0))).toBeNull()
})
it("keeps stable or declining results actionable without attributing causality", () => {
  for (const answers of [previous, previous.map((r) => ({ ...r, response: "Другой" }))]) {
    const result = monthlyDetails(
      pairMonthlyAnswers([{ ...group, answers }], previous, 2)!,
      "MONITOR_AGENT",
      [],
      [],
    )
    expect(result.sections.some((s) => s.id === "needs-change")).toBe(true)
    expect(result.sections.some((s) => s.id === "next-month")).toBe(true)
  }
})

it.each(["MONITOR_START","MONITOR_PRO","MONITOR_AGENT"] as const)("gives a specific next step and measurement for %s", tier => {
  const absent = previous.map(row => ({...row,response:"Другой"}))
  for (const [before, after, step] of [
    [previous, absent, "прежний и новый"],
    [absent, absent, "видел ли робот"],
    [absent, previous, "верно ли описаны"],
  ] as const) {
    const pairs = pairMonthlyAnswers([{...group,answers:after}], before, 2)!
    const plan = monthlyDetails(pairs,tier,[],[]).sections.find(s => s.id === "next-month")!.lines.join(" ")
    expect(plan).toContain(step)
    expect(plan).toContain("Как проверить")
    expect(plan).toContain(group.card.query)
  }
})
