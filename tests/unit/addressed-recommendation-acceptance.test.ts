import * as React from "react"
import { beforeEach, afterEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { geoReportJob } from "@/tests/fixtures/geo-report"
import { basicAnalysisForJob } from "@/lib/report/basic-report"
import { buildBasicAnalysis } from "@/lib/report/basic-analysis"
import { reportDelivery } from "@/lib/report/report-delivery"
import { inspectTechnicalPage } from "@/lib/analysis/technical-page-audit"
const m=vi.hoisted(()=>({load:vi.fn(),pdf:vi.fn(),pptx:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUnique:m.load}}}))
vi.mock("@/lib/report/render-pdf",()=>({renderReportPdf:m.pdf}))
vi.mock("@/lib/report/pptx-gen",()=>({generatePptx:m.pptx}))
import { GET as html } from "@/app/api/report/[id]/download-html/route"
import { GET as pdf } from "@/app/api/report/[id]/download-pdf/route"
import { GET as pptx } from "@/app/api/report/[id]/download-pptx/route"
const basic=()=>({...geoReportJob(),tier:"BASIC"})
const params={params:Promise.resolve({id:"geo"})}
const request=(format:string)=>new NextRequest(`https://app.kaligeo.by/api/report/geo/download-${format}?token=secret-token`)
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal("React",React);m.pdf.mockResolvedValue(Buffer.from("%PDF"));m.pptx.mockResolvedValue(Buffer.from("pptx"))})
afterEach(()=>vi.unstubAllGlobals())
it("does not turn a low mention rate into a generic website defect, including BASIC and empty source data",()=>{
 const job=basic();for(const row of job.queryResults)row.response="Other"
 expect(basicAnalysisForJob(job)?.actions).toEqual([])
 expect(buildBasicAnalysis("Software",[]).actions).toEqual([])
 const delivery=reportDelivery(job)
 expect(delivery.projection?.actionPlan).toEqual({"30d":[],"60d":[],"90d":[]})
})
it("feeds only saved URL/evidence/action/recheck/metric hypotheses into BASIC and all three exports",async()=>{
 const job=basic(),checkedAt="2026-11-21T00:00:00.000Z"
 const page=inspectTechnicalPage(job.websiteUrl,{url:job.websiteUrl,status:200,headers:{"content-type":"text/html"},body:'<meta name="robots" content="noindex">',redirects:[]},{status:200,body:"User-agent: *\nAllow: /"},checkedAt)
 const source={...job,analysisSnapshot:{...job.analysisSnapshot,technicalAudit:{version:"technical-site-v1",checkedAt,selected:1,discovered:1,omitted:0,pages:[page],limitations:[]}}}
 const action=basicAnalysisForJob(source)!.actions[0]
 expect(action).toMatchObject({url:"https://brand.test/",findingId:"index-directives",observedAt:checkedAt,effect:"hypothesis",expectedGeoMetric:"native-owned-citation-rate"})
 expect(action.observation).toContain("noindex")
 expect(action.check).toContain("GEO")
 m.load.mockResolvedValue(source)
 const replies=await Promise.all([html(request("html"),params),pdf(request("pdf"),params),pptx(request("pptx"),params)])
 for(const response of replies)expect(response.status).toBe(200)
 expect(await replies[0].text()).toContain(action.url)
 expect(m.pdf.mock.calls[0][0].basicAnalysis.actions).toEqual([action])
 expect(m.pptx.mock.calls[0][0].basicAnalysis.actions).toEqual([action])
})
it("publishes N/A rather than fabricated first actions when technical provenance is missing",async()=>{
 m.load.mockResolvedValue(basic())
 const replies=await Promise.all([html(request("html"),params),pdf(request("pdf"),params),pptx(request("pptx"),params)])
 expect(await replies[0].text()).toContain("Адресные действия: N/A")
 expect(m.pdf.mock.calls[0][0].basicAnalysis.actions).toEqual([])
 expect(m.pptx.mock.calls[0][0].basicAnalysis.actions).toEqual([])
})
