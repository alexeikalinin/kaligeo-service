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
 const pptx=await generatePptx({market:"ru",companyName:job.companyName,websiteUrl:job.websiteUrl,completedAt:job.completedAt,overallScore:data.overallScore,visibilityScores:data.visibilityScores,weakPoints:data.weakPoints,actionPlan:data.actionPlan,competitorMatrix:data.competitorMatrix,measurementNotes:delivery.notes})
 const archive=await zip.loadAsync(pptx)
 const slides=await Promise.all(Object.entries(archive.files).filter(([name])=>/^ppt\/slides\/slide\d+\.xml$/.test(name)).map(([,file])=>file.async("string")))
 expect(slides.length).toBeGreaterThan(1)
 expect(slides.join(" ")).toContain(delivery.payload.fingerprint)
 expect(slides.join(" ")).toContain("geo-report-v1")
},20000)
