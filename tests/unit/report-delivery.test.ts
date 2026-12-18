import { PanelCoverageSummary } from "@/components/report/PanelCoverageSummary"
import { coverageJob, plannedCoverage } from "@/tests/fixtures/panel-coverage"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { geoReportJob } from "@/tests/fixtures/geo-report"
import { buildPdfData } from "@/lib/report/pdf-data"
import { prepareReportJob, reportDelivery } from "@/lib/report/report-delivery"
import { reviewedCompetitiveGapFixture } from "@/tests/fixtures/competitive-gaps"
import { GeoMetricSummary } from "@/components/report/GeoMetricSummary"
import { RECOMMENDATION_VERSION } from "@/lib/analysis/recommendation-evidence"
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
it("does not expose recommendation evidence from obsolete rule versions or silently rescore saved answers",()=>{
 const job=geoReportJob(),legacy={version:"recommendation-rules-v1",recommended:99,privateMarker:"LEGACY_FALSE_RECOMMENDATION"}
 const input={...job,analysisSnapshot:{...job.analysisSnapshot,recommendationMetrics:legacy}}
 const delivery=reportDelivery(input)
 expect(delivery.payload.evidence.recommendation).toBeNull()
 expect(delivery.notes.join(" ")).toContain("сохранённый контракт")
 expect(JSON.stringify(delivery.payload)).not.toContain("LEGACY_FALSE_RECOMMENDATION")
 expect(input.analysisSnapshot.recommendationMetrics).toEqual(legacy)
 const current=reportDelivery({...job,analysisSnapshot:{...job.analysisSnapshot,recommendationMetrics:{...legacy,version:RECOMMENDATION_VERSION}}})
 expect(current.payload.evidence.recommendation).toBeNull() // Matching version alone cannot authorize evidence.
 expect(current.payload.fingerprint).not.toBe(delivery.payload.fingerprint)
})
it("revalidates competitive evidence before delivery and removes stale actions without exposing review internals",async()=>{
 const {job}=reviewedCompetitiveGapFixture()
 const prepared=await prepareReportJob({...geoReportJob(),...job})
 const summary=prepared.competitiveGapReport!
 expect(summary.counts?.limitedGaps).toBe(1)
 expect(summary.entries[0].action).not.toBeNull()
 const publicJson=JSON.stringify(summary)
 for(const privateField of ["admin-session","coverageRationale","rawHash","reviewerId"])expect(publicJson).not.toContain(privateField)
 expect(reportDelivery(prepared).payload.evidence.competitiveGaps).toEqual(summary)
 const changed=structuredClone(job)
 changed.analysisSnapshot.factualAudit.sources[0].text+=" Changed after review."
 const stale=await prepareReportJob({...geoReportJob(),...changed})
 expect(stale.competitiveGapReport?.entries[0].action).toBeNull()
 expect(stale.competitiveGapReport?.counts?.unavailable).toBe(1)
 expect(reportDelivery(stale).payload.fingerprint).not.toBe(reportDelivery(prepared).payload.fingerprint)
})
it("delivers reviewed competitive actions and source metadata consistently to web notes, HTML, PDF and PPTX",async()=>{
 const {job}=reviewedCompetitiveGapFixture(),base=geoReportJob()
 const source={...base,...job,analysisSnapshot:{...base.analysisSnapshot,...job.analysisSnapshot,questionCards:base.analysisSnapshot.questionCards.map(card=>({...card,entityId:"brand"}))}}
 m.load.mockResolvedValue(source)
 const prepared=await prepareReportJob(source),view=reportDelivery(prepared),entry=prepared.competitiveGapReport!.entries[0]
 expect(view.payload.state).toBe("measured")
 expect(entry.evidence).toHaveLength(2)
 const responses=await Promise.all([pdf(request("pdf"),params),html(request("html"),params),pptx(request("pptx"),params)])
 for(const response of responses){expect(response.status).toBe(200);expect(response.headers.get("x-geo-report-fingerprint")).toBe(view.payload.fingerprint)}
 const outputs=[view.notes.join(" "),await responses[1].text(),m.render.mock.calls[0][0].measurementNotes.join(" "),m.pptx.mock.calls[0][0].measurementNotes.join(" ")]
 for(const output of outputs){
  expect(output).toContain(entry.action!.url);expect(output).toContain(entry.action!.change);expect(output).toContain(entry.action!.verification)
  expect(output).toContain("Эффект — гипотеза");expect(output).toContain("https://rival.test/product");expect(output).toContain(entry.evidence[0].capturedAt)
  for(const privateField of ["admin-session","coverageRationale","reviewerId","rawHash","Интеграция ERP включена."])expect(output).not.toContain(privateField)
 }
 const changed=structuredClone(source);changed.analysisSnapshot.factualAudit.sources[0].text+=" Changed after review."
 m.load.mockResolvedValue(changed);m.render.mockClear();m.pptx.mockClear()
 const staleResponses=await Promise.all([pdf(request("pdf"),params),html(request("html"),params),pptx(request("pptx"),params)])
 for(const response of staleResponses)expect(response.status).toBe(200)
 const staleOutputs=[reportDelivery(await prepareReportJob(changed)).notes.join(" "),await staleResponses[1].text(),m.render.mock.calls[0][0].measurementNotes.join(" "),m.pptx.mock.calls[0][0].measurementNotes.join(" ")]
 for(const output of staleOutputs){expect(output).toContain("N/A");expect(output).not.toContain(entry.action!.change);expect(output).not.toContain("https://rival.test/product")}
})
it("feeds the same fingerprint/counters to web, HTML, PDF and PPTX without mutating stored legacy numbers",async()=>{
 const job=geoReportJob(),view=reportDelivery(job)
 expect(renderToStaticMarkup(React.createElement(GeoMetricSummary,{payload:view.payload}))).toContain("50% (2/4)")
 expect(buildPdfData(job as never).data.overallScore).toBe(50)
 const responses=await Promise.all([pdf(request("pdf"),params),html(request("html"),params),pptx(request("pptx"),params)])
 for(const res of responses){expect(res.status).toBe(200);expect(res.headers.get("x-geo-report-fingerprint")).toBe(view.payload.fingerprint);expect(res.headers.get("cache-control")).toContain("no-store");expect(res.headers.get("x-geo-projection-version")).toBe("geo-display-v2")}
 expect(await responses[1].text()).toContain("50")
 expect(m.render.mock.calls[0][0].overallScore).toBe(50)
 expect(m.pptx.mock.calls[0][0].overallScore).toBe(50)
 expect(m.render.mock.calls[0][0].visibilityScores.CHATGPT).toMatchObject({mentionRate:50,citationRate:null,positiveCount:null})
 expect(m.pptx.mock.calls[0][0].visibilityScores.CHATGPT).toMatchObject({mentionRate:50,citationRate:null,positiveCount:null})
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

it("delivers the same addressed URL/evidence/action/recheck through HTML, PDF and PPTX",async()=>{
 const {inspectTechnicalPage}=await import("@/lib/analysis/technical-page-audit")
 const job=geoReportJob(),checkedAt="2026-11-21T00:00:00.000Z"
 const page=inspectTechnicalPage(job.websiteUrl,{url:job.websiteUrl,status:200,headers:{"content-type":"text/html"},body:'<meta name="robots" content="noindex">',redirects:[]},{status:200,body:"User-agent: *\nAllow: /"},checkedAt)
 const source={...job,analysisSnapshot:{...job.analysisSnapshot,technicalAudit:{version:"technical-site-v1",checkedAt,selected:1,discovered:1,omitted:0,pages:[page],limitations:[]}}}
 m.load.mockResolvedValue(source)
 const expected=reportDelivery(source).payload.addressedRecommendations.recommendations[0]
 expect(expected.findingId).toBe("index-directives")
 const responses=await Promise.all([pdf(request("pdf"),params),html(request("html"),params),pptx(request("pptx"),params)])
 const markup=await responses[1].text()
 for(const response of responses)expect(response.status).toBe(200)
 for(const notes of [m.render.mock.calls[0][0].measurementNotes,m.pptx.mock.calls[0][0].measurementNotes]){
  const text=notes.join(" ");expect(text).toContain(expected.url);expect(text).toContain(expected.action);expect(text).toContain(expected.verification.expected);expect(text).toContain("гипотеза")
 }
 expect(markup).toContain("Доказательство:")
 expect(markup).toContain(expected.url)
})

it("does not publish conflicting legacy semantic findings through current exports",async()=>{
 const job=geoReportJob()
 Object.assign(job.report,{weakPoints:[{id:"legacy",title:"UNVERIFIED_CAUSE",description:"UNVERIFIED_CAUSE",severity:"high",detected:true}],competitorMatrix:[{name:"UNVERIFIED_RIVAL",mentionCount:99,platforms:["CHATGPT"]}],actionPlan:{"30d":[{title:"UNVERIFIED_UPLIFT",description:"UNVERIFIED_UPLIFT",effort:"low",impact:"high"}],"60d":[],"90d":[]},sourcesReport:{text:"UNVERIFIED_SOURCE"}})
 m.load.mockResolvedValue(job)
 const delivery=reportDelivery(job)
 expect(delivery.projection).toMatchObject({weakPoints:[],competitorMatrix:[],actionPlan:{"30d":[],"60d":[],"90d":[]},sourcesReport:null})
 const responses=await Promise.all([pdf(request("pdf"),params),html(request("html"),params),pptx(request("pptx"),params)])
 const markup=await responses[1].text()
 for(const marker of ["UNVERIFIED_CAUSE","UNVERIFIED_RIVAL","UNVERIFIED_UPLIFT","UNVERIFIED_SOURCE"])expect(markup).not.toContain(marker)
 expect(m.render.mock.calls[0][0].weakPoints).toEqual([])
 expect(m.pptx.mock.calls[0][0].competitorMatrix).toEqual([])
 expect(m.pptx.mock.calls[0][0].semanticUnavailable).toBe(true)
 expect(job.report.weakPoints).toHaveLength(1)
 expect(reportDelivery({...job,analysisSnapshot:null}).projection).toBeNull()
})
