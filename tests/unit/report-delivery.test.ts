import { PanelCoverageSummary } from "@/components/report/PanelCoverageSummary"
import { coverageJob, plannedCoverage } from "@/tests/fixtures/panel-coverage"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { geoReportJob } from "@/tests/fixtures/geo-report"
import { buildPdfData } from "@/lib/report/pdf-data"
import { reportDelivery } from "@/lib/report/report-delivery"
import { GeoMetricSummary } from "@/components/report/GeoMetricSummary"
const m=vi.hoisted(()=>({load:vi.fn(),render:vi.fn(),pptx:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUnique:m.load}}}))
vi.mock("@/lib/report/render-pdf",()=>({renderReportPdf:m.render}))
vi.mock("@/lib/report/pptx-gen",()=>({generatePptx:m.pptx}))
import { GET as pdf } from "@/app/api/report/[id]/download-pdf/route"
import { GET as html } from "@/app/api/report/[id]/download-html/route"
import { GET as pptx } from "@/app/api/report/[id]/download-pptx/route"
const request=(format:string,token="secret-token")=>new NextRequest(`https://app.kaligeo.ru/api/report/geo/download-${format}?token=${token}`)
const params={params:Promise.resolve({id:"geo"})}
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal("React",React);m.load.mockResolvedValue(geoReportJob());m.render.mockResolvedValue(Buffer.from("pdf"));m.pptx.mockResolvedValue(Buffer.from("pptx"))})
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks()})
it("feeds the same fingerprint/counters to web, HTML, PDF and PPTX without mutating stored legacy numbers",async()=>{
 const job=geoReportJob(),view=reportDelivery(job)
 expect(renderToStaticMarkup(React.createElement(GeoMetricSummary,{payload:view.payload}))).toContain("50% (2/4)")
 expect(buildPdfData(job as never).data.overallScore).toBe(50)
 const responses=await Promise.all([pdf(request("pdf"),params),html(request("html"),params),pptx(request("pptx"),params)])
 for(const res of responses){expect(res.status).toBe(200);expect(res.headers.get("x-geo-report-fingerprint")).toBe(view.payload.fingerprint);expect(res.headers.get("cache-control")).toContain("no-store")}
 expect(await responses[1].text()).toContain("50")
 expect(m.render.mock.calls[0][0].overallScore).toBe(50)
 expect(m.pptx.mock.calls[0][0].overallScore).toBe(50)
 expect(m.pptx.mock.calls[0][0].measurementNotes.join(" ")).toContain(view.payload.fingerprint)
 expect(job.report.overallScore).toBe(99)
})
it("rejects token/tier failures before PDF rendering",async()=>{
 expect((await pdf(request("pdf","wrong"),params)).status).toBe(403)
 expect(m.render).not.toHaveBeenCalled()
 const gates=await import("@/lib/gates")
 vi.spyOn(gates,"getTierConfig").mockReturnValueOnce({...gates.getTierConfig("STANDARD"),hasPdf:false})
 expect((await pdf(request("pdf"),params)).status).toBe(403)
 expect(m.render).not.toHaveBeenCalled()
})
it("does not deliver a misleading complete export for missing answers",async()=>{
 const job=geoReportJob();job.queryResults.shift();m.load.mockResolvedValue(job)
 const responses=await Promise.all([pdf(request("pdf"),params),html(request("html"),params),pptx(request("pptx"),params)])
 expect(responses.map(r=>r.status)).toEqual([409,409,409]);expect(m.render).not.toHaveBeenCalled();expect(m.pptx).not.toHaveBeenCalled()
})
it("always regenerates a current PDF when answers change instead of redirecting to the archived blob",async()=>{
 const first=await pdf(request("pdf"),params)
 const job=geoReportJob();job.queryResults[0].response="Other";m.load.mockResolvedValue(job)
 const second=await pdf(request("pdf"),params)
 expect(second.headers.get("x-geo-report-fingerprint")).not.toBe(first.headers.get("x-geo-report-fingerprint"))
 expect(second.headers.get("location")).toBeNull();expect(m.render).toHaveBeenCalledTimes(2)
 expect(m.render.mock.calls[1][0].overallScore).toBe(25)
})

it("shows explicit panel gaps in the web component and every export's shared notes using current query scope",async()=>{
 const source=coverageJob(),base=geoReportJob()
 const job={...base,companyName:"FlowerShop",generatedQueries:source.generatedQueries,selectedPlatforms:["CHATGPT"],analysisSnapshot:{...base.analysisSnapshot,...source.analysisSnapshot,panelCoverage:plannedCoverage()},queryResults:source.generatedQueries.map((query,i)=>({...base.queryResults[0],id:`coverage-${i}`,platform:"CHATGPT",query,response:i?"Other":"FlowerShop"}))}
 m.load.mockResolvedValue(job)
 const view=reportDelivery(job)
 expect(view.payload.questionCoverage.state).toBe("gaps")
 expect(view.payload.questionCoverage.expectedGroups).toBe(2)
 const markup=renderToStaticMarkup(React.createElement(PanelCoverageSummary,{summary:view.payload.questionCoverage}))
 expect(markup).toContain("Пробел");expect(markup).toContain("Минск")
 await Promise.all([pdf(request("pdf"),params),html(request("html"),params),pptx(request("pptx"),params)])
 expect(m.render.mock.calls[0][0].measurementNotes.join(" ")).toContain("Пробел:")
 expect(m.pptx.mock.calls[0][0].measurementNotes.join(" ")).toContain("Пробел:")
 const stale=reportDelivery({...job,generatedQueries:null})
 expect(stale.payload.questionCoverage.state).toBe("stale")
 expect(stale.notes.join(" ")).toContain("покрытие N/A")
 expect(stale.notes.join(" ")).not.toContain("Пробел:")
})
