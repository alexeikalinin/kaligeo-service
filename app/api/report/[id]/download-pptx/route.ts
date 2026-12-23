import {decisionBrief} from "@/lib/report/decision-brief"
import { prepareReportJob, reportDelivery, exportHeaders } from "@/lib/report/report-delivery"
import {basicAnalysisForJob} from "@/lib/report/basic-report"
import type {Market} from "@/lib/market"
import { NextRequest, NextResponse } from "next/server"
import { attachmentHeader } from "@/lib/report/download-utils"
import { getTierConfig, type Tier } from "@/lib/gates"
import { prisma } from "@/lib/prisma"
import { generatePptx } from "@/lib/report/pptx-gen"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const token = req.nextUrl.searchParams.get("token")

  const job = await prisma.auditJob.findUnique({
    where: { id },
    include: { report: true,queryResults:true,baselineJob:{include:{report:true,queryResults:true}} },
  })

  if (!job || !job.report) {
    return NextResponse.json({ error: "Отчёт не найден" }, { status: 404 })
  }
  if (!token || job.reportToken !== token) {
    return NextResponse.json({ error: "Неверный токен" }, { status: 403 })
  }

  if (!getTierConfig(job.tier as Tier).hasPdf) {
    return NextResponse.json({ error: "upgrade_required" }, { status: 403 })
  }

  if(job.status!=="COMPLETED")return NextResponse.json({error:"report_not_ready"},{status:409,headers:{"Cache-Control":"private, no-store"}})
  const preparedJob=await prepareReportJob(job)
  const delivery=reportDelivery(preparedJob)
  if(delivery.payload.state==="partial")return NextResponse.json({error:"incomplete_measurement",payload:delivery.payload},{status:409,headers:exportHeaders(delivery.payload.fingerprint)})
  if(req.nextUrl.searchParams.get("format")==="xlsx"){
    const {workbook}=await import("@/lib/report/workbook")
    return new NextResponse(new Uint8Array(await workbook(preparedJob.analysisSnapshot)),{headers:{...exportHeaders(delivery.payload.fingerprint),"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":attachmentHeader("kaligeo-tasks.xlsx","kaligeo-tasks.xlsx")}})
  }
  const report = {...job.report,...delivery.projection}

  type PS = { platform: string; score: number; mentionCount: number; totalQueries: number; citationRate: number }
  type WP = { title: string; description: string; severity: "high" | "medium" | "low" }
  type AI = { title: string; description: string; effort?: string; impact?: string }
  type CE = { name: string; platforms?: string[]; mentionCount?: number }

  const actionPlanRaw = report.actionPlan as {
    strategy?: string
    "30d"?: AI[]
    "60d"?: AI[]
    "90d"?: AI[]
  }

  const buffer = await generatePptx({executive:req.nextUrl.searchParams.get("view")==="executive",semanticUnavailable:delivery.payload.state!=="historical",historical:delivery.payload.state==="historical",measurementNotes:delivery.notes,market:job.market as Market,
    brief:decisionBrief(preparedJob,delivery.payload,{current:preparedJob,previous:job.baselineJob}),
    basicAnalysis:basicAnalysisForJob(preparedJob,delivery.payload),
    companyName: job.companyName,
    websiteUrl: job.websiteUrl,
    completedAt: job.completedAt,
    overallScore: report.overallScore,
    visibilityScores: report.visibilityScores as Record<string, PS>,
    weakPoints: (report.weakPoints as WP[]) ?? [],
    actionPlan: actionPlanRaw,
    competitorMatrix: (report.competitorMatrix as CE[]) ?? [],
  })

  const filename = `kaligeo-${job.companyName.replace(/[^a-zа-я0-9]/gi, "-")}-${new Date().toISOString().slice(0, 10)}.pptx`

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      ...exportHeaders(delivery.payload.fingerprint),
      "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "Content-Disposition": attachmentHeader(filename, `kaligeo-${job.id}.pptx`),
    },
  })
}
