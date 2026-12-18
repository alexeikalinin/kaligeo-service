import { savedReportAnswers, HISTORICAL_REPORT_TITLE, HISTORICAL_REPORT_DESCRIPTION } from "@/lib/report/report-state"
import { prepareReportJob, reportDelivery, currentPdfPath, exportHeaders } from "@/lib/report/report-delivery"
import { followupBaselineScore } from "@/lib/report/followup-score"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { compareAudits } from "@/lib/analysis/compare-audits"
import { getTierConfig, type Tier } from "@/lib/gates"
import { partialBasicAudit } from "@/lib/report/partial-audit"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const token = req.nextUrl.searchParams.get("token")

  const job = await prisma.auditJob.findUnique({
    where: { id },
    include: {
      report: true,
      baselineJob: { include: { report: true,queryResults:true } },
      queryResults:true,
    },
  })

  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (job.reportToken !== token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const partial=partialBasicAudit(job)
  if(partial)return NextResponse.json({status:job.status,ready:false,reportState:"partial",companyName:job.companyName,geoPayload:partial.payload,availableAnswers:savedReportAnswers(job,partial.payload),platformAvailability:partial.platforms,notice:{title:partial.title,message:partial.message}},{headers:exportHeaders(partial.payload.fingerprint)})
  if (job.status !== "COMPLETED" || !job.report) {
    return NextResponse.json({ status: job.status, ready: false })
  }

  const preparedJob=await prepareReportJob(job)
  const delivery=reportDelivery(preparedJob)
  if(delivery.payload.state==="partial")return NextResponse.json({ready:false,error:"incomplete_measurement",geoPayload:delivery.payload,availableAnswers:savedReportAnswers(job,delivery.payload)},{status:409,headers:exportHeaders(delivery.payload.fingerprint)})
  const currentReport={...job.report,...delivery.projection}
  const baselineDelivery=job.baselineJob?.report?reportDelivery(job.baselineJob):null
  const tierConfig = getTierConfig(job.tier as Tier)
  let comparison = null

  if (tierConfig.hasComparison && job.baselineJob?.report && followupBaselineScore(job,job.baselineJob)!==null && baselineDelivery?.payload.state==="measured") {
    const baseline = job.baselineJob
    const baselineReport = {...baseline.report!,...baselineDelivery.projection}
    comparison = compareAudits(
      {
        discovery: tierConfig.isSubscription ? baselineDelivery!.payload.discovery.mention : undefined,
            overallScore: baselineReport.overallScore,
        visibilityScores: baselineReport.visibilityScores as never,
        weakPoints: baselineReport.weakPoints as never,
        competitorMatrix: baselineReport.competitorMatrix as never,
        companyName: baseline.companyName,
        createdAt: baseline.completedAt ?? baseline.createdAt,
      },
      {
        discovery: tierConfig.isSubscription ? delivery.payload.discovery.mention : undefined,
            overallScore: currentReport.overallScore,
        visibilityScores: currentReport.visibilityScores as never,
        weakPoints: currentReport.weakPoints as never,
        competitorMatrix: currentReport.competitorMatrix as never,
        companyName: job.companyName,
        createdAt: job.completedAt ?? job.createdAt,
      }
    )
  }

  return NextResponse.json({
    ready: true,
    companyName: job.companyName,
    websiteUrl: job.websiteUrl,
    niche: job.niche,
    tier: job.tier,
    createdAt: job.createdAt,
    completedAt: job.completedAt,
    pdfUrl: tierConfig.hasPdf?currentPdfPath(job):null,
    report: currentReport,
    reportState:delivery.payload.state,
    historicalNotice:delivery.payload.state==="historical"?{title:HISTORICAL_REPORT_TITLE,description:HISTORICAL_REPORT_DESCRIPTION}:null,
    availableAnswers:savedReportAnswers(job,delivery.payload),
    geoPayload:delivery.payload,
    measurementNotes:delivery.notes,
    comparison,
    shareOfVoice:null,
    competitivePosition:null,
  },{headers:exportHeaders(delivery.payload.fingerprint)})
}
