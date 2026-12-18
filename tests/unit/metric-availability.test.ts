import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"
import { geoReportJob } from "@/tests/fixtures/geo-report"
import { canonicalReportMetrics } from "@/lib/report/geo-payload"
import { reportDelivery } from "@/lib/report/report-delivery"
import { buildPdfData } from "@/lib/report/pdf-data"
import { compareAudits } from "@/lib/analysis/compare-audits"
import { PlatformScoreCard } from "@/components/report/PlatformScoreCard"
import { ProgressComparison } from "@/components/report/ProgressComparison"

afterEach(()=>vi.unstubAllGlobals())
const html=(element:React.ReactElement)=>{vi.stubGlobal("React",React);return renderToStaticMarkup(element)}
it("never projects mentions into citations or an unmeasured sentiment into zero, even with legacy values",()=>{
 const job=geoReportJob()
 job.report.visibilityScores={CHATGPT:{citationRate:98,positiveCount:7}} as never
 const {projection,payload}=canonicalReportMetrics(job)
 expect(payload.projectionVersion).toBe("geo-display-v2")
 expect(projection?.visibilityScores.CHATGPT).toMatchObject({score:50,mentionRate:50,citationRate:null,positiveCount:null})
 expect(buildPdfData(job as never).data.visibilityScores.CHATGPT).toMatchObject({citationRate:null,positiveCount:null})
 expect((job.report.visibilityScores as Record<string,{citationRate:number}>).CHATGPT.citationRate).toBe(98)
 expect(reportDelivery(job).notes.join(" ")).toContain("Тональность по аспектам")
})
it("renders unknown sentiment as N/A and preserves observed zero in the display model",()=>{
 const score=canonicalReportMetrics(geoReportJob()).projection!.visibilityScores.CHATGPT
 const markup=html(React.createElement(PlatformScoreCard,{score}))
 expect(markup).toContain("Тональность: N/A")
 expect(markup).not.toContain("Позитивных: 0")
 const measuredZero=html(React.createElement(PlatformScoreCard,{score:{...score,score:0,mentionCount:0,positiveCount:0}}))
 expect(measuredZero).not.toContain("Тональность: N/A")
 expect(measuredZero).toContain("Позитивных: 0")
 expect(measuredZero).toContain("Не упоминается")
})
it("compares explicit mention rates without coercing unknown citations to zero; displays the correct delta",()=>{
 const baselineJob=geoReportJob(),currentJob=geoReportJob()
 currentJob.queryResults[1].response="Brand"
 const base={...canonicalReportMetrics(baselineJob).projection!,companyName:"Brand",createdAt:"2026-11-20",weakPoints:[],competitorMatrix:[]}
 const current={...canonicalReportMetrics(currentJob).projection!,companyName:"Brand",createdAt:"2026-11-26",weakPoints:[],competitorMatrix:[]}
 const comparison=compareAudits(base,current)
 expect(comparison.platformDeltas.CHATGPT).toMatchObject({mentionRateDelta:50,citationRateDelta:null,prevCitationRate:null,currCitationRate:null})
 const markup=html(React.createElement(ProgressComparison,{comparison}))
 expect(markup).toContain("+50")
 const legacy={...base,visibilityScores:{CHATGPT:{platform:"CHATGPT",score:10,mentionCount:1,citationRate:90}}}
 expect(compareAudits(legacy,current).platformDeltas.CHATGPT.mentionRateDelta).toBeNull()
 const zero={...base,visibilityScores:{...base.visibilityScores,CHATGPT:{...base.visibilityScores.CHATGPT,mentionRate:0}}}
 expect(compareAudits(zero,current).platformDeltas.CHATGPT.mentionRateDelta).toBe(100)
})
it("does not turn invalid or missing rates into a numeric delta in API or UI",()=>{
 const base={...canonicalReportMetrics(geoReportJob()).projection!,companyName:"Brand",createdAt:"2026-11-20",weakPoints:[],competitorMatrix:[]}
 for(const rate of [undefined,null,NaN,Infinity,-1,101]){
  const previous={...base,visibilityScores:{CHATGPT:{...base.visibilityScores.CHATGPT,mentionRate:rate}}}
  const result=compareAudits(previous,base)
  expect(result.platformDeltas.CHATGPT.mentionRateDelta).toBeNull()
  expect(html(React.createElement(ProgressComparison,{comparison:result}))).toContain("N/A")
 }
})
