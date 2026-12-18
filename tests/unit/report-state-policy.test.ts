import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { geoReportJob } from "@/tests/fixtures/geo-report"
import { reportDelivery } from "@/lib/report/report-delivery"
import { savedReportAnswers } from "@/lib/report/report-state"
import { basicAnalysisForJob } from "@/lib/report/basic-report"
import { buildPdfData } from "@/lib/report/pdf-data"
import { SavedReportAnswers } from "@/components/report/SavedReportAnswers"
import { HistoricalReport } from "@/components/report/HistoricalReport"
const m=vi.hoisted(()=>({load:vi.fn(),render:vi.fn(),update:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUnique:m.load},queryResult:{findMany:vi.fn()}}}))
vi.mock("@/lib/report/render-pdf",()=>({renderReportPdf:m.render}))
import { GET as reportData } from "@/app/api/report/data/[id]/route"
import { POST as internalPdf } from "@/app/api/report/generate-pdf/route"
const params={params:Promise.resolve({id:"geo"})}
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal("React",React);vi.stubEnv("INTERNAL_SECRET","internal-test");m.render.mockResolvedValue(Buffer.from("%PDF"))})
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})

it("does not compute a convenient BASIC subset for partial or historical data, nor prepare a misleading partial PDF",()=>{
 const job={...geoReportJob(),tier:"BASIC"}
 expect(basicAnalysisForJob(job)?.rate).toBe(50)
 job.queryResults.shift()
 expect(basicAnalysisForJob(job)).toBeUndefined()
 expect(()=>buildPdfData(job as never)).toThrow("incomplete_measurement")
 expect(basicAnalysisForJob({...geoReportJob(),tier:"BASIC",analysisSnapshot:null})).toBeUndefined()
 const archive=buildPdfData({...geoReportJob(),tier:"BASIC",analysisSnapshot:null} as never)
 expect(archive.data.historical).toBe(true)
 expect(archive.data.overallScore).toBe(99)
 expect(archive.data.basicAnalysis).toBeUndefined()
 expect(archive.data.entityMeasurements).toBeUndefined()
})
it("keeps complete raw evidence accessible for partial panels without projecting sentiment or treating missing text as a negative",()=>{
 const job=geoReportJob();job.queryResults.shift()
 job.queryResults[0].response='<script>untrusted</script> '+"raw ".repeat(500)
 job.queryResults.push({...job.queryResults[0],id:"off-panel",query:"unapproved",response:""})
 const answers=savedReportAnswers(job,reportDelivery(job).payload)
 const markup=renderToStaticMarkup(React.createElement(SavedReportAnswers,{answers}))
 expect(markup).toContain("&lt;script&gt;untrusted&lt;/script&gt;")
 expect(markup).toContain("raw ".repeat(500))
 expect(markup).not.toContain("<script>")
 expect(markup).toContain("off-panel")
 expect(markup).toContain("Пустой сохранённый ответ")
 expect(answers.find(row=>row.id==="off-panel")?.panel).toBe("unassigned")
 expect(answers[0]).not.toHaveProperty("sentiment")
})
it("labels the stored historical zero and unknown values without making new current metrics",()=>{
 const job={...geoReportJob(),analysisSnapshot:null}
 const answers=savedReportAnswers(job,reportDelivery(job).payload)
 const markup=renderToStaticMarkup(React.createElement(HistoricalReport,{companyName:"Brand",report:{overallScore:0,visibilityScores:{CHATGPT:{score:0},GEMINI:{}}},answers}))
 expect(markup).toContain("Архивный отчёт")
 expect(markup).toContain("архивный индекс: 0 / 100")
 expect(markup).toContain("Gemini API: архивный индекс N/A")
 expect(markup).not.toContain("Причина отсутствия")
 expect(answers.every(row=>row.panel==="unassigned")).toBe(true)
})
it("exposes partial evidence only after token authentication and never delivers a fallback aggregate",async()=>{
 const job=geoReportJob();job.queryResults.shift();m.load.mockResolvedValue(job)
 const bad=await reportData(new NextRequest("https://app.kaligeo.by/api/report/data/geo?token=wrong"),params)
 expect(bad.status).toBe(401)
 expect(await bad.text()).not.toContain("availableAnswers")
 const good=await reportData(new NextRequest("https://app.kaligeo.by/api/report/data/geo?token=secret-token"),params)
 const body=await good.json()
 expect(good.status).toBe(409)
 expect(body.availableAnswers).toHaveLength(5)
 expect(body.geoPayload.discovery.mention.value).toBeNull()
 expect(body).not.toHaveProperty("report")
})
it("does not rerun legacy SoV or positioning when delivering historical data",async()=>{
 m.load.mockResolvedValue({...geoReportJob(),analysisSnapshot:null,competitors:["Rival"]})
 const response=await reportData(new NextRequest("https://app.kaligeo.by/api/report/data/geo?token=secret-token"),params)
 const body=await response.json()
 expect(body.reportState).toBe("historical")
 expect(body.historicalNotice.title).toContain("Архивный")
 expect(body.report.overallScore).toBe(99)
 expect(body.shareOfVoice).toBeNull();expect(body.competitivePosition).toBeNull()
})
it("keeps trusted pipeline PDF generation possible during delivery, but blocks incomplete panels before rendering",async()=>{
 const request=()=>new NextRequest("https://app.kaligeo.by/api/report/generate-pdf",{method:"POST",headers:{"x-internal-secret":"internal-test","Content-Type":"application/json"},body:JSON.stringify({jobId:"geo"})})
 const job={...geoReportJob(),status:"DELIVERING"}
 m.load.mockResolvedValue(job)
 expect((await internalPdf(request())).status).toBe(200)
 expect(m.render).toHaveBeenCalledTimes(1)
 job.queryResults.shift()
 expect((await internalPdf(request())).status).toBe(409)
 expect(m.render).toHaveBeenCalledTimes(1)
})

it("delivers an intentional partial BASIC inspection with HTTP 200 without claiming report readiness",async()=>{
 const job={...geoReportJob(),tier:"BASIC",status:"FAILED",report:null,executionDiagnostics:[{platform:"CHATGPT",failures:[{reason:"timeout",error:"PRIVATE_PROVIDER_BODY"}]}]}
 job.queryResults.shift();Object.assign(job.analysisSnapshot,{partialAudit:{version:"basic-partial-audit-v1"}});m.load.mockResolvedValue(job)
 const response=await reportData(new NextRequest("https://app.kaligeo.by/api/report/data/geo?token=secret-token"),params)
 const body=await response.json()
 expect(response.status).toBe(200);expect(body.ready).toBe(false);expect(body.reportState).toBe("partial")
 expect(body.geoPayload.discovery.mention.value).toBeNull();expect(body.availableAnswers).toHaveLength(5)
 expect(body.platformAvailability[0].reason).toBe("timeout");expect(body.platformAvailability[0].message).not.toContain("баланс")
 expect(body).not.toHaveProperty("report");expect(JSON.stringify(body)).not.toContain("PRIVATE_PROVIDER_BODY")
 const bad=await reportData(new NextRequest("https://app.kaligeo.by/api/report/data/geo?token=wrong"),params)
 expect(bad.status).toBe(401)
})
