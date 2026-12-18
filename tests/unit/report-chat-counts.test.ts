import { expect, it } from "vitest"
import { paidAudit } from "../fixtures/paid-audit"
import { measuredChatAnswer } from "@/lib/report/chat-context"
import { reportDelivery } from "@/lib/report/report-delivery"

it.each(["STANDARD","ADVANCED"] as const)("keeps %s totals separate from audience counts",tier=>{
  const job=paidAudit(tier)
  const p=reportDelivery(job).payload
  const answer=measuredChatAnswer(job,"Сколько упоминаний без подсказки бренда по аудиториям?")
  expect(answer?.split("\n")[0]).toContain(p.discovery.mention.numerator+"/"+p.discovery.mention.denominator+" (")
  expect(p.entities.length).toBeGreaterThan(0)
  for(const e of p.entities)expect(answer).toContain(e.audienceName+" — "+e.mentions+"/"+e.answers+" (")
  expect(measuredChatAnswer(job,"Сколько упоминаний без подсказки и почему?")).toBeNull()
})
