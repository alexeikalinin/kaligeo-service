import { prisma } from "../prisma"
import { applyCoverageOperation, coverageScope, readPanelCoverage, type CoverageOperation } from "./journal"
import { panelCoverageSummary } from "../analysis/panel-coverage"
export const panelCoverageEnabled=()=>process.env.PANEL_COVERAGE_ENABLED==="true"
export class CoverageConflict extends Error{}
export function readCoverage(job:{analysisSnapshot:unknown;generatedQueries:unknown}){
 return{audit:readPanelCoverage(job.analysisSnapshot),summary:panelCoverageSummary(job.analysisSnapshot,job.generatedQueries)}
}
export async function applyPanelCoverage(job:{id:string;analysisSnapshot:unknown;generatedQueries:unknown},input:CoverageOperation,actor:string){
 let scope:ReturnType<typeof coverageScope>
 try{scope=coverageScope(job.analysisSnapshot,job.generatedQueries)}catch{throw new CoverageConflict("Current business map and question approvals are required")}
 const audit=readPanelCoverage(job.analysisSnapshot,scope)
 if(audit.revision!==input.revision||audit.businessMapHash!==scope.businessMapHash||audit.cardsHash!==scope.cardsHash)throw new CoverageConflict("Coverage scope/revision changed; reload or create a new audit")
 const next=applyCoverageOperation(audit,input,scope,actor)
 const s=job.analysisSnapshot as {businessMap:unknown;questionCards:unknown;businessMapReview:{hash:string};questionReview:{hash:string}}
 const saved=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{panelCoverage}',${JSON.stringify(next)}::jsonb) WHERE id=${job.id} AND COALESCE(("analysisSnapshot"->'panelCoverage'->>'revision')::integer,0)=${audit.revision} AND "generatedQueries"=${JSON.stringify(job.generatedQueries)}::jsonb AND "analysisSnapshot"->'businessMap'=${JSON.stringify(s.businessMap)}::jsonb AND "analysisSnapshot"->'questionCards'=${JSON.stringify(s.questionCards)}::jsonb AND "analysisSnapshot"->'businessMapReview'->>'state'='approved' AND "analysisSnapshot"->'businessMapReview'->>'hash'=${s.businessMapReview.hash} AND "analysisSnapshot"->'questionReview'->>'state'='approved' AND "analysisSnapshot"->'questionReview'->>'hash'=${s.questionReview.hash}`
 if(saved!==1)throw new CoverageConflict("Coverage or its source approval changed while saving")
 const snapshot={...(job.analysisSnapshot as object),panelCoverage:next}
 return{audit:next,summary:panelCoverageSummary(snapshot,job.generatedQueries)}
}
