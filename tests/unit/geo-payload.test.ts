import { expect, it } from "vitest"
import { geoReportJob } from "@/tests/fixtures/geo-report"
import { buildGeoReportPayload, canonicalReportMetrics, reportFingerprint } from "@/lib/report/geo-payload"
import { basicAnalysisForJob } from "@/lib/report/basic-report"
import { reportDelivery, currentPdfPath } from "@/lib/report/report-delivery"
it("derives discovery and recognition independently from approved names instead of legacy flags or score",()=>{
 const job=geoReportJob(),p=buildGeoReportPayload(job)
 expect(p.state).toBe("measured")
 expect(p.discovery.mention).toMatchObject({numerator:2,denominator:4,value:50})
 expect(p.recognition.mention).toMatchObject({numerator:2,denominator:2,value:100})
 expect(p.discovery.coverage).toMatchObject({numerator:4,denominator:4,value:100})
 expect(canonicalReportMetrics(job).projection?.overallScore).toBe(50)
 expect(p.entities[0]).toMatchObject({mentions:2,answers:4,rate:50})
 const basic=basicAnalysisForJob({...job,tier:"BASIC"},p)!
 expect(basic.rate).toBe(50);expect(basic.answerCount).toBe(4)
})
it("does not silently turn missing or duplicate expected answers into a favourable subset",()=>{
 const j=geoReportJob();j.queryResults.pop();j.queryResults.shift()
 expect(buildGeoReportPayload(j).discovery.mention.value).toBeNull()
 const duplicate=geoReportJob();duplicate.queryResults.push(duplicate.queryResults[0])
 expect(buildGeoReportPayload(duplicate).state).toBe("partial")
 expect(canonicalReportMetrics(duplicate).projection).toBeNull()
})
it("does not infer a complete panel from incomplete or duplicated question-card mappings",()=>{
 const j=geoReportJob();j.analysisSnapshot.questionCards.pop()
 expect(buildGeoReportPayload(j).state).toBe("partial")
 const duplicate=geoReportJob();duplicate.analysisSnapshot.questionCards.push(duplicate.analysisSnapshot.questionCards[0])
 expect(buildGeoReportPayload(duplicate).discovery.mention.value).toBeNull()
})
it("keeps the saved contract fingerprint stable across object/answer order but changes it on visible evidence changes",()=>{
 const j=geoReportJob(),initial=reportFingerprint(j)
 expect(reportFingerprint({...j,queryResults:[...j.queryResults].reverse()})).toBe(initial)
 expect(reportFingerprint({...j,analysisSnapshot:JSON.parse(JSON.stringify(j.analysisSnapshot))})).toBe(initial)
 j.queryResults[0].response="Other"
 expect(reportFingerprint(j)).not.toBe(initial)
 const same=geoReportJob();Object.assign(same.analysisSnapshot,{factualAudit:{revision:1}})
 expect(reportFingerprint(same)).not.toBe(initial)
 expect(reportFingerprint({...geoReportJob(),pdfUrl:"different-archival-url"} as ReturnType<typeof geoReportJob>)).toBe(initial)
})
it("labels old reports as historical and never backfills a current metric",()=>{
 const j=geoReportJob(),legacy={...j,analysisSnapshot:null}
 expect(buildGeoReportPayload(legacy).state).toBe("historical")
 expect(canonicalReportMetrics(legacy).projection).toBeNull()
 expect(reportDelivery(legacy).notes.join(" ")).toContain("Исторический отчёт")
 expect(currentPdfPath(j)).toBe("/api/report/geo/download-pdf?token=secret-token")
})
