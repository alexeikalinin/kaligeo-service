import { it, expect } from "vitest"
import { monthlyProgress } from "../../lib/report/monthly-progress"
const query = "Сколько стоит ремонт консоли?"
function sample(answer: string, version = "1") {
  return {
    analysisSnapshot: {
      entityMeasurementVersion: "1",
      methodologyVersion: version,
      scoreVersion: "entity-frequency-v1",
      questionCards: [
        { decision: "accept", query, mentionRule: { metric: "discovery", names: ["GamePark"] } },
      ],
    },
    generatedQueries: [query],
    selectedPlatforms: ["Gemini"],
    queryResults: [{ query, platform: "Gemini", response: answer }],
  }
}
it("keeps the lost question and only compares equal panels", () => {
  const now = sample("Другой сервис")
  expect(monthlyProgress(now, sample("GamePark"))).toMatchObject({
    score: 0,
    losses: 1,
    comparable: true,
    evidence: expect.stringContaining(query),
  })
  expect(monthlyProgress(now, sample("GamePark", "2"))?.comparable).toBe(false)
  expect(monthlyProgress({ ...now, selectedPlatforms: ["Gemini", "Claude"] }, now)?.comparable).toBe(false)
  expect(monthlyProgress(sample(""))).toBeNull()
})

it("rotates tied gaps, flags repeats and gives priority to losses", () => {
  const other = "Где найти сервисный центр в Минске?"
  const j = sample("Чужая компания")
  j.generatedQueries.push(other)
  j.analysisSnapshot.questionCards.push({ ...j.analysisSnapshot.questionCards[0], query: other })
  j.queryResults.push({ ...j.queryResults[0], query: other })
  const july = { ...j, completedAt: new Date("2026-07-15") }
  const aug = { ...j, completedAt: new Date("2026-08-15") }
  expect(monthlyProgress(aug, july)?.evidence).not.toEqual(monthlyProgress(july)?.evidence)
  expect(monthlyProgress(aug, july)?.task).toContain("двух замерах")
  expect(
    monthlyProgress(aug, {
      ...j,
      queryResults: [j.queryResults[0], { ...j.queryResults[1], response: "GamePark" }],
    })?.task,
  ).toContain("диагностику")
})
import { outcome, questionBaseline } from "../../lib/implementation/outcome"
import type { ImplementationTask } from "../../lib/implementation/journal"
it("checks the exact implemented question after the change on an identical panel", () => {
  const make = (answer: string, date: string) => {
    const j = sample(answer)
    return {
      ...j,
      tier: "MONITOR_AGENT",
      subscriptionId: "s",
      queryResults: j.queryResults.map((x) => ({ ...x, createdAt: new Date(date) })),
    }
  }
  const before = make("Другая компания", "2026-10-12")
  const after = make("GamePark", "2026-11-12")
  const t = {
    implementedAt: "2026-10-13",
    title: query,
    aiBaseline: questionBaseline(before, query),
  } as ImplementationTask
  expect(outcome(t, before)).toContain("Ждём")
  expect(outcome(t, after)).toContain("0/1 → 1/1")
  expect(outcome(t, { ...after, subscriptionId: "another" })).toContain("несопоставимы")
})
it("distinguishes service provision from delivery", () => {
  const j = sample("Конкурент")
  const text = "Кто предоставляет услуги по настройке оборудования?"
  j.generatedQueries[0] = j.queryResults[0].query = j.analysisSnapshot.questionCards[0].query = text
  expect(monthlyProgress(j)?.task).toContain("поддерживаемые модели")
  expect(monthlyProgress(j)?.task).not.toContain("самовывоза")
})

it("shows both directions at equal totals and rejects a different measurement passport", () => {
  function period(hit: string, hash = "same") {
    const j = sample("")
    const selectedPlatforms = ["Gemini", "Grok"]
    return { ...j, selectedPlatforms, analysisSnapshot: { ...j.analysisSnapshot, measurementPassport: { hash } },
      queryResults: selectedPlatforms.map(platform => ({query,platform,response:platform===hit?"GamePark":"Другой"})) }
  }
  const result = monthlyProgress(period("Grok"), period("Gemini"))
  expect(result?.evidence).toContain("Перестали упоминать — Gemini")
  expect(result?.evidence).toContain("Начали упоминать — Grok")
  expect(monthlyProgress(period("Grok"), period("Gemini","changed"))?.comparable).toBe(false)
})

it("explains zero mentions without treating missing responses as negative evidence", () => {
  const j = sample("Конкурент")
  const full = monthlyProgress(j)!
  expect(full.evidence).toContain("Бренд не назван ни в одном ответе (0/1)")
  expect(full.check).toContain("впервые")
  const incomplete = monthlyProgress({...j, selectedPlatforms: [...j.selectedPlatforms, "OTHER"]})!
  expect(incomplete.task).toContain("пропущенные запросы")
  expect(incomplete.check).toContain("Не считайте пропуски")
  expect(monthlyProgress(sample("GamePark"))!.check).toContain("первоисточником")
})
it("prefers evidence on an exact tie but still prioritizes lost mentions",()=>{
 const j=sample("Конкурент")
 const other="Что проверить перед заказом?"
 j.generatedQueries.push(other)
 j.analysisSnapshot.questionCards.push({...j.analysisSnapshot.questionCards[0],query:other})
 j.queryResults.push({...j.queryResults[0],query:other})
 const prefer=(q:string)=>Number(q===other)
 expect(monthlyProgress(j,undefined,new Set(),"",prefer)?.query).toBe(other)
 const older={...j,queryResults:[{...j.queryResults[0],response:"GamePark"},j.queryResults[1]]}
 expect(monthlyProgress(j,older,new Set(),"",prefer)?.query).toBe(query)
})

it("reports offsetting changes without treating missing answers as losses", async () => {
  const { followUpActions } = await import("../../lib/report/implementation-test")
  const a = {query, platform:"GEMINI", response:"GamePark"}
  const b = {query, platform:"GROK", response:"Другой"}
  const groups = [{card:{query,mentionRule:{names:["GamePark"]}},answers:[a,b],hits:[a]}]
  const edits = [{draft:{url:"https://example.org/"},focus:{query}}] as Parameters<typeof followUpActions>[1]
  const old = [{...a,response:"Другой"},{...b,response:"GamePark"}]
  const text = followUpActions(groups,edits,old)[0].lines.join(" ")
  expect(text).toContain("1/2 → 1/2")
  expect(text).toContain("Начали упоминать")
  expect(text).toContain("Перестали упоминать")
  expect(followUpActions(groups,edits,old.slice(1))[0].lines.join(" ")).not.toContain("→")
})
