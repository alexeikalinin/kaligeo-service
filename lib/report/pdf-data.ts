import {editorialOf} from "./editorial"
import {decisionBrief} from "./decision-brief"
import type { GeoReportInput } from "./geo-payload"
import type { Prisma } from "@prisma/client"
import type { ReportData } from "@/components/pdf/ReportPDFDocument"
import { basicAnalysisForJob } from "./basic-report"
import { reportDelivery } from "./report-delivery"
import { getMarketConfig, type Market } from "../market"
import { isCompetitorCategory } from "../analysis/competitor-names"
export type PdfJob = Prisma.AuditJobGetPayload<{include:{report:true;queryResults:true}}>
export function buildPdfData(job:PdfJob & {baselineJob?:PdfJob|null} & Pick<GeoReportInput,"factualReport">):{data:ReportData;delivery:ReturnType<typeof reportDelivery>}{
  if(!job.report)throw new Error("Report not found")
  const delivery=reportDelivery(job)
  if(delivery.payload.state==="partial")throw new Error("incomplete_measurement")
  const report = {...job.report,...delivery.projection} as unknown as {
    visibilityScores: Record<string, { platform: string; score: number; citationRate: number | null; totalQueries: number; mentionCount: number; positiveCount: number | null }>
    competitorMatrix: { name: string; platforms: string[]; mentionCount: number }[]
    weakPoints: { id: string; title: string; description: string; severity: "low" | "medium" | "high"; detected: boolean }[]
    actionPlan: { "30d": { title: string; description: string; effort: "low" | "medium" | "high"; impact: "low" | "medium" | "high" }[]; "60d": { title: string; description: string; effort: "low" | "medium" | "high"; impact: "low" | "medium" | "high" }[]; "90d": { title: string; description: string; effort: "low" | "medium" | "high"; impact: "low" | "medium" | "high" }[] }
    overallScore: number
  }

  report.competitorMatrix = report.competitorMatrix.filter(competitor => !isCompetitorCategory(competitor.name))
  const data = {
    editorial:editorialOf(job.analysisSnapshot),
    brief:decisionBrief(job,delivery.payload,{current:job,previous:job.baselineJob}),
    historical:delivery.payload.state==="historical",
    measurementNotes:delivery.notes,
    basicAnalysis:basicAnalysisForJob(job,delivery.payload),
    reportUrl:job.source==="qa-acceptance"?undefined:`${getMarketConfig(job.market as Market).appUrl}/report/${job.id}?token=${encodeURIComponent(job.reportToken)}`,
    entityMeasurements:delivery.payload.state==="historical"?undefined:delivery.payload.entities,measurementMode:delivery.payload.state!=="historical",
    coverage: delivery.payload.state==="historical" ? [] : delivery.coverage,
    companyName: job.companyName,
    websiteUrl: job.websiteUrl,
    niche: job.niche,
    tier: job.tier,
    overallScore: report.overallScore,
    createdAt: job.completedAt??job.createdAt,
    visibilityScores: report.visibilityScores,
    competitorMatrix: report.competitorMatrix,
    weakPoints: report.weakPoints,
    actionPlan: report.actionPlan,
  }

  return {data,delivery}
}
