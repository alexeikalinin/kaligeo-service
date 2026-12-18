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
