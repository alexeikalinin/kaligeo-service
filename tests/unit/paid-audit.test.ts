import { it, expect } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { createElement } from "react"
import { writeFileSync } from "node:fs"
import { paidAudit } from "../fixtures/paid-audit"
import { TIER_CONFIG, type Tier } from "@/lib/gates"
import { buildPdfData, type PdfJob } from "@/lib/report/pdf-data"
import { DecisionBrief } from "@/components/report/DecisionBrief"
import { renderReportPdf } from "@/lib/report/render-pdf"
import { decisionBrief } from "@/lib/report/decision-brief"
import { reportDelivery } from "@/lib/report/report-delivery"
it.each(Object.keys(TIER_CONFIG) as Tier[])(
  "renders verified decision evidence for %s",
  async (tier) => {
    const job = paidAudit(tier)
    const { data, delivery } = buildPdfData(job as unknown as PdfJob)
    const brief = data.brief!
    const cfg = TIER_CONFIG[tier]
    expect(brief.limitations).toEqual([])
    expect(delivery.payload.discovery.mention.denominator).toBe((cfg.queryCount - 2) * cfg.platforms.length)
    expect(delivery.payload.recognition.mention.denominator).toBe(2 * cfg.platforms.length)
    expect(brief).toEqual(decisionBrief(job, reportDelivery(job).payload))
    const markup = renderToStaticMarkup(createElement(DecisionBrief, { brief }))
    expect(markup).toContain(job.generatedQueries[0])
    expect(markup.includes("До 90-го дня")).toBe(cfg.hasActionPlan)
    expect(markup.includes("контент-команды")).toBe(cfg.hasAnalysisAgent)
    expect(markup.includes("Следующий замер подписки")).toBe(cfg.isSubscription)
    expect(markup).not.toContain("999/")
    if (cfg.hasActionPlan) expect(markup).toContain("Лепесток · ")
    if(cfg.isSubscription){
      const previous={...job,id:"prior",completedAt:new Date("2026-10-21T00:00:00Z"),
        queryResults:job.queryResults.map(row=>row.query.includes("свадьбы")?{...row,response:"Другой продавец"}:row)}
      data.brief=decisionBrief(job,delivery.payload,{current:job,previous})
      const change=data.brief?.sections.find(s=>s.id==="change")
      expect(change?.lines.join(" ")).toContain("п.п.")
      expect(change?.lines.join(" ")).toContain("стало")
    }
    if (process.env.GEO_SAMPLE_DIR) {
      const pdf = await renderReportPdf({ ...data, reportUrl: undefined })
      expect(pdf.subarray(0, 4).toString()).toBe("%PDF")
      writeFileSync(process.env.GEO_SAMPLE_DIR + "/" + tier + ".pdf", pdf)
    }
  },
  30000,
)
it("does not convert incomplete or obsolete data into a client brief", () => {
  const job = paidAudit("STANDARD")
  job.queryResults.pop()
  expect(decisionBrief(job, reportDelivery(job).payload)).toBeUndefined()
})
