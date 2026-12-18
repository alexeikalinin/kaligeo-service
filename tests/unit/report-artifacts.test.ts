import * as React from "react"
import { createRequire } from "node:module"
import { afterEach, expect, it, vi } from "vitest"
import { geoReportJob } from "@/tests/fixtures/geo-report"
import { buildPdfData } from "@/lib/report/pdf-data"
import { renderReportPdf } from "@/lib/report/render-pdf"
import { generatePptx } from "@/lib/report/pptx-gen"
const require=createRequire(import.meta.url)
const zip=createRequire(require.resolve("pptxgenjs"))("jszip") as {loadAsync(buffer:Buffer):Promise<{files:Record<string,{async(type:"string"):Promise<string>}>}>}
afterEach(()=>vi.unstubAllGlobals())
it("renders an actual PDF with local Cyrillic fonts and writes the shared contract into real PPTX slides",async()=>{
 vi.stubGlobal("React",React)
 const job=geoReportJob(),{data,delivery}=buildPdfData(job as never)
 const pdf=await renderReportPdf(data)
 expect(pdf.subarray(0,4).toString()).toBe("%PDF")
 expect(pdf.byteLength).toBeGreaterThan(1000)
 const pptx=await generatePptx({semanticUnavailable:true,market:"ru",companyName:job.companyName,websiteUrl:job.websiteUrl,completedAt:job.completedAt,overallScore:data.overallScore,visibilityScores:data.visibilityScores,weakPoints:data.weakPoints,actionPlan:data.actionPlan,competitorMatrix:data.competitorMatrix,measurementNotes:delivery.notes})
 const archive=await zip.loadAsync(pptx)
 const slides=await Promise.all(Object.entries(archive.files).filter(([name])=>/^ppt\/slides\/slide\d+\.xml$/.test(name)).map(([,file])=>file.async("string")))
 expect(slides.length).toBeGreaterThan(1)
 expect(slides.join(" ")).toContain(delivery.payload.fingerprint)
 expect(slides.join(" ")).toContain("geo-report-v1")
 expect(slides.join(" ")).toContain("проверенная конкурентная матрица отсутствует")
 expect(slides.join(" ")).toContain("общий план роста не подтверждён")
 expect(slides.join(" ")).not.toContain("Конкуренты не обнаружены в AI-ответах")
 expect(slides.join(" ")).not.toContain("Внедрите рекомендации Action Plan")
 if(process.env.GEO_REPORT_QA_DIR){const {writeFile}=await import("node:fs/promises");const {join}=await import("node:path");await writeFile(join(process.env.GEO_REPORT_QA_DIR,"updated.pdf"),pdf);await writeFile(join(process.env.GEO_REPORT_QA_DIR,"updated.pptx"),pptx)}
},20000)

it("generates historical exports with archive labels while retaining the saved score",async()=>{
 vi.stubGlobal("React",React)
 const job={...geoReportJob(),tier:"BASIC",analysisSnapshot:null}
 const {data,delivery}=buildPdfData(job as never)
 expect(data.overallScore).toBe(99)
 expect(data.basicAnalysis).toBeUndefined()
 const pdf=await renderReportPdf(data)
 expect(pdf.subarray(0,4).toString()).toBe("%PDF")
 const pptx=await generatePptx({historical:true,market:"ru",companyName:job.companyName,websiteUrl:job.websiteUrl,completedAt:job.completedAt,overallScore:data.overallScore,visibilityScores:data.visibilityScores,weakPoints:data.weakPoints,actionPlan:data.actionPlan,competitorMatrix:data.competitorMatrix,measurementNotes:delivery.notes})
 const archive=await zip.loadAsync(pptx)
 const cover=await archive.files["ppt/slides/slide1.xml"].async("string")
 expect(cover).toContain("Архивный отчёт")
 expect(cover).toContain("СОХРАНЁННЫЙ АРХИВНЫЙ ИНДЕКС")
 expect(cover).toContain("99")
 if(process.env.GEO_REPORT_QA_PDF){const {writeFile}=await import("node:fs/promises");await writeFile(process.env.GEO_REPORT_QA_PDF,pdf)}
},20000)
