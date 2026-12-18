import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, afterEach, expect, it, vi } from "vitest"
import { geoReportJob } from "@/tests/fixtures/geo-report"
const m=vi.hoisted(()=>({load:vi.fn(),dashboard:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUnique:m.load}}}))
vi.mock("@/components/report/ReportDashboard",()=>({ReportDashboard:()=>{m.dashboard();throw Error("Legacy dashboard must not render")}}))
vi.mock("next/navigation",()=>({notFound:()=>{throw Error("NOT_FOUND")}}))
import ReportPage from "@/app/report/[id]/page"
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal("React",React)})
afterEach(()=>vi.unstubAllGlobals())
const props=(token="secret-token")=>({params:Promise.resolve({id:"geo"}),searchParams:Promise.resolve({token})})
it("shows partial source answers and archive state through the real page entry without invoking the legacy dashboard",async()=>{
 const partial=geoReportJob();partial.queryResults.shift();m.load.mockResolvedValue(partial)
 const markup=renderToStaticMarkup(await ReportPage(props()))
 expect(markup).toContain("Панель неполна")
 expect(markup).toContain("Сохранённые ответы (5)")
 expect(markup).toContain("CHATGPT-1")
 m.load.mockResolvedValue({...geoReportJob(),analysisSnapshot:null})
 const archive=renderToStaticMarkup(await ReportPage(props()))
 expect(archive).toContain("Архивный отчёт")
 expect(archive).toContain("архивный индекс: 99 / 100")
 expect(archive).toContain("Сохранённые ответы (6)")
 expect(m.dashboard).not.toHaveBeenCalled()
})
it("checks report authentication before rendering historical or partial source text",async()=>{
 m.load.mockResolvedValue({...geoReportJob(),analysisSnapshot:null})
 await expect(ReportPage(props("wrong"))).rejects.toThrow("NOT_FOUND")
 expect(m.dashboard).not.toHaveBeenCalled()
})

it("shows an intentional partial BASIC run without a Report row and keeps raw provider diagnostics private",async()=>{
 const job={...geoReportJob(),tier:"BASIC",status:"FAILED",report:null,executionDiagnostics:[{platform:"CHATGPT",failures:[{reason:"quota",error:"PRIVATE_PROVIDER_BODY"}]}]}
 job.queryResults.shift();Object.assign(job.analysisSnapshot,{partialAudit:{version:"basic-partial-audit-v1"}});m.load.mockResolvedValue(job)
 const markup=renderToStaticMarkup(await ReportPage(props()))
 expect(markup).toContain("Частичный аудит: платформа недоступна")
 expect(markup).toContain("Квота провайдера")
 expect(markup).toContain("Сохранённые ответы (5)")
 expect(markup).not.toContain("PRIVATE_PROVIDER_BODY");expect(markup).not.toContain("Аудит остановлен")
 expect(m.dashboard).not.toHaveBeenCalled()
 await expect(ReportPage(props("wrong"))).rejects.toThrow("NOT_FOUND")
})
