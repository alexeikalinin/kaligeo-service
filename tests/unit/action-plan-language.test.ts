import { expect, it, vi } from "vitest"
const m = vi.hoisted(() => ({ generate: vi.fn() }))
vi.mock("ai", () => ({ generateText: m.generate }))
vi.mock("@/lib/models", () => ({ getActionPlanModel: () => "mock-model" }))
import { generateActionPlan } from "@/lib/report/action-plan-gen"
import type { PlatformScore } from "@/lib/analysis/calculate-scores"

it("uses observed mention counters and the API mode instead of the deprecated citation alias", async () => {
  m.generate.mockResolvedValue({ text: '{"30d":[],"60d":[],"90d":[]}' })
  const score = { platform: "ALISA", score: 0, mentionCount: 0, totalQueries: 0, citationRate: 99 } as PlatformScore
  await generateActionPlan("Retailer", "магазин", [], { ALISA: score }, 0)
  const prompt = m.generate.mock.calls[0][0].prompt
  expect(prompt).toContain("YandexGPT Lite API (relay)")
  expect(prompt).toContain("упоминания: 0/0 ответов (не измерено)")
  expect(prompt).not.toContain("99%")
  expect(prompt).toContain("не сроки гарантированного роста")
  expect(prompt).toContain("Не выдавай API-замер YandexGPT Lite за проверку приложения Алиса")
})
