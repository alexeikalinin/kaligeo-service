import { prepareReportJob, reportDelivery, currentPdfPath, exportHeaders } from "@/lib/report/report-delivery"
import { followupBaselineScore } from "@/lib/report/followup-score"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { compareAudits } from "@/lib/analysis/compare-audits"
import { getTierConfig, type Tier } from "@/lib/gates"
import { calculateShareOfVoice } from "@/lib/analysis/share-of-voice"
import { calculateCompetitivePosition } from "@/lib/analysis/competitive-positioning"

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
  if (job.status !== "COMPLETED" || !job.report) {
    return NextResponse.json({ status: job.status, ready: false })
  }

  const preparedJob=await prepareReportJob(job)
  const delivery=reportDelivery(preparedJob)
  if(delivery.payload.state==="partial")return NextResponse.json({ready:false,error:"incomplete_measurement",geoPayload:delivery.payload},{status:409,headers:exportHeaders(delivery.payload.fingerprint)})
  const currentReport={...job.report,...delivery.projection}
  const baselineDelivery=job.baselineJob?.report?reportDelivery(job.baselineJob):null
  const tierConfig = getTierConfig(job.tier as Tier)
  let comparison = null

  if (tierConfig.hasComparison && job.baselineJob?.report && followupBaselineScore(job,job.baselineJob)!==null && baselineDelivery?.payload.state==="measured") {
    const baseline = job.baselineJob
    const baselineReport = {...baseline.report!,...baselineDelivery.projection}
    comparison = compareAudits(
      {
        overallScore: baselineReport.overallScore,
        visibilityScores: baselineReport.visibilityScores as never,
        weakPoints: baselineReport.weakPoints as never,
        competitorMatrix: baselineReport.competitorMatrix as never,
        companyName: baseline.companyName,
        createdAt: baseline.createdAt,
      },
      {
        overallScore: currentReport.overallScore,
        visibilityScores: currentReport.visibilityScores as never,
        weakPoints: job.report.weakPoints as never,
        competitorMatrix: job.report.competitorMatrix as never,
        companyName: job.companyName,
        createdAt: job.createdAt,
      }
    )
  }

  // SoV и позиционирование — вычисляем на лету для STANDARD+
  let shareOfVoice = null
  let competitivePosition = null

  if (delivery.payload.state==="historical" && tierConfig.hasShareOfVoice && job.competitors.length > 0) {
    const queryResults = await prisma.queryResult.findMany({ where: { jobId: id } })
    if (queryResults.length > 0) {
      shareOfVoice = calculateShareOfVoice(queryResults, job.companyName, job.competitors)
      competitivePosition = calculateCompetitivePosition(queryResults, job.competitors)
    }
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
    geoPayload:delivery.payload,
    measurementNotes:delivery.notes,
    comparison,
    shareOfVoice,
    competitivePosition,
  },{headers:exportHeaders(delivery.payload.fingerprint)})
}
