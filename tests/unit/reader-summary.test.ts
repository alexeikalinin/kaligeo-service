import { it, expect } from "vitest"
import { paidAudit } from "../fixtures/paid-audit"
import { TIER_CONFIG, type Tier } from "@/lib/gates"
import { decisionBrief } from "@/lib/report/decision-brief"
import { readerSummary } from "@/lib/report/reader-summary"
import { reportDelivery } from "@/lib/report/report-delivery"
it.each(Object.keys(TIER_CONFIG) as Tier[])(
  "keeps the original counts and separates direct questions for %s",
  (tier) => {
    const job = paidAudit(tier)
    const p = reportDelivery(job).payload
    const result = decisionBrief(job, p)!.summary!
    expect(result.total).toBe(p.discovery.mention.denominator)
    expect(result.hits).toBe(p.discovery.mention.numerator)
    expect(result.directTotal).toBe(p.recognition.mention.denominator)
    expect(result.questions).toBe(TIER_CONFIG[tier].queryCount - 2)
    expect(result.steps.map((s) => s.owner)).toEqual(["Редактор", "Владелец бизнеса", "Аналитик"])
  },
)
it("counts each answer once and excludes names that the question supplied", () => {
  const p = reportDelivery(paidAudit("STANDARD")).payload
  const query = "Кто работает рядом с Garden?"
  const answers = ["Garden и Park. Park работает круглосуточно.", "Garden и Parkside"].map((response) => ({
    query,
    platform: "CHATGPT",
    response,
  }))
  const group = { card: { query }, answers, hits: [] }
  const result = readerSummary("Flowers", ["Garden", "Park", "Park", "интернет-магазины"], [group], p)
  expect(result.example?.values).toEqual([
    { name: "Flowers", hits: 0 },
    { name: "Park", hits: 1 },
  ])
  expect(result.example?.total).toBe(2)
  expect(readerSummary("Flowers", ["Garden"], [group], p).example).toBeUndefined()
})
it("shows offsetting gains and losses instead of calling the whole month unchanged", () => {
  const p = reportDelivery(paidAudit("MONITOR_AGENT")).payload
  const total = { name: "Итого", gains: 2, losses: 2, before: 5, after: 5, total: 20 }
  const result = readerSummary("Flowers", [], [], p, undefined, {
    total,
    platforms: [],
    from: "01.11",
    delta: "0",
  })
  expect(result.headline).toContain("ответы изменились")
  expect(result.takeaway).toContain("потерянных — 2")
})
