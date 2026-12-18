import { entitySoVNotes } from "../analysis/entity-share-of-voice"
import { citationMetricNotes } from "../analysis/citation-metrics"
import { recommendationReadContext } from "./recommendation-context"
import { recommendationNotes } from "../analysis/recommendation-metrics"
import { competitiveGapReportContext } from "../competitive-gaps/service"
import { HISTORICAL_REPORT_TITLE, HISTORICAL_REPORT_DESCRIPTION } from "./report-state"
import { panelCoverageNotes } from "../analysis/panel-coverage"
import { factualReportContext } from "../facts/service"
import { canonicalReportMetrics, type GeoReportInput } from "./geo-payload"
import { measurementNotes } from "../analysis/measurement-passport"
export function reportDelivery(job:GeoReportInput){
 const metrics=canonicalReportMetrics(job)
 return {...metrics,notes:[...(metrics.payload.state==="historical"?[HISTORICAL_REPORT_TITLE,HISTORICAL_REPORT_DESCRIPTION]:[]),...metrics.notes,...measurementNotes(job.analysisSnapshot,{entitySoV:entitySoVNotes({entitySoV:metrics.payload.evidence.entitySoV,comparisonSelection:(job.analysisSnapshot as {comparisonSelection?:string}|null)?.comparisonSelection}),citations:citationMetricNotes({citationMetrics:metrics.payload.evidence.citation}),recommendation:recommendationNotes(job.analysisSnapshot,recommendationReadContext(job)),facts:job.factualReport?.notes,questionCoverage:panelCoverageNotes(job.analysisSnapshot,job.generatedQueries)})]}
}
export function exportHeaders(fingerprint:string){return {"Cache-Control":"private, no-store","X-GEO-Report-Fingerprint":fingerprint,"X-GEO-Payload-Version":"geo-report-v1","X-GEO-Projection-Version":"geo-display-v2"}}
export function currentPdfPath(job:{id:string;reportToken:string}){return `/api/report/${encodeURIComponent(job.id)}/download-pdf?token=${encodeURIComponent(job.reportToken)}`}

/** Only after report authentication. Read-time provenance validation never updates the audit. */
export async function prepareReportJob<T extends GeoReportInput>(job:T):Promise<T & {factualReport?:{metrics:unknown;notes:string[]};competitiveGapReport?:GeoReportInput["competitiveGapReport"]}>{
 let prepared:T & {factualReport?:{metrics:unknown;notes:string[]};competitiveGapReport?:GeoReportInput["competitiveGapReport"]}=job
 const snapshot=job.analysisSnapshot as {factualAudit?:unknown;competitiveGaps?:unknown}|null
 if(job.id&&snapshot?.factualAudit)prepared={...prepared,factualReport:await factualReportContext(job.id,job.analysisSnapshot)}
 if(job.id&&job.status==="COMPLETED"&&typeof job.websiteUrl==="string"&&Array.isArray(job.competitors)&&snapshot?.competitiveGaps){
  prepared={...prepared,competitiveGapReport:competitiveGapReportContext({id:job.id,status:job.status,websiteUrl:job.websiteUrl,competitors:job.competitors,analysisSnapshot:job.analysisSnapshot})}
 }
 return prepared
}
