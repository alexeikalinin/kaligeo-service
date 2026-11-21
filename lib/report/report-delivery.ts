import { panelCoverageNotes } from "../analysis/panel-coverage"
import { factualReportContext } from "../facts/service"
import { canonicalReportMetrics, type GeoReportInput } from "./geo-payload"
import { measurementNotes } from "../analysis/measurement-passport"
export function reportDelivery(job:GeoReportInput){
 const metrics=canonicalReportMetrics(job)
 return {...metrics,notes:[...metrics.notes,...measurementNotes(job.analysisSnapshot,{facts:job.factualReport?.notes,questionCoverage:panelCoverageNotes(job.analysisSnapshot,job.generatedQueries)})]}
}
export function exportHeaders(fingerprint:string){return {"Cache-Control":"private, no-store","X-GEO-Report-Fingerprint":fingerprint,"X-GEO-Payload-Version":"geo-report-v1"}}
export function currentPdfPath(job:{id:string;reportToken:string}){return `/api/report/${encodeURIComponent(job.id)}/download-pdf?token=${encodeURIComponent(job.reportToken)}`}

/** Only after report authentication. Read-time provenance validation never updates the audit. */
export async function prepareReportJob<T extends GeoReportInput>(job:T):Promise<T & {factualReport?:{metrics:unknown;notes:string[]}}>{
 if(!job.id||!(job.analysisSnapshot as {factualAudit?:unknown}|null)?.factualAudit)return job
 return {...job,factualReport:await factualReportContext(job.id,job.analysisSnapshot)}
}
