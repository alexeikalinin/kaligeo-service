import { canonicalReportMetrics } from "@/lib/report/geo-payload"
import {compatibleMeasurements,measurementOrigin} from "@/lib/analysis/measurement-compatibility"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

/**
 * GET /api/audit/history?email=X&companyName=Y&token=Z
 *
 * Возвращает историю аудитов для клиента в хронологическом порядке.
 * Token-gated: нужен действующий reportToken от любого из аудитов.
 */
export async function GET(req: NextRequest) {
  const email = req.nextUrl.searchParams.get("email")
  const companyName = req.nextUrl.searchParams.get("companyName")
  const token = req.nextUrl.searchParams.get("token")

  if (!token) {
    return NextResponse.json({ error: "Token required" }, { status: 401 })
  }
  if (!email && !companyName) {
    return NextResponse.json({ error: "email or companyName required" }, { status: 400 })
  }

  // Проверяем, что token принадлежит одному из аудитов этого клиента
  const tokenCheck = await prisma.auditJob.findFirst({
    where: { reportToken: token },
    select: { generatedQueries:true,selectedPlatforms:true,analysisSnapshot:true,clientEmail: true, companyName: true, websiteUrl: true, market: true, source: true },
  })
  if (!tokenCheck) {
    return NextResponse.json({ error: "Invalid token" }, { status: 401 })
  }

  // Scope history to the report's owner, website and market, never caller-supplied identity.
  if ((email && email.toLowerCase() !== tokenCheck.clientEmail.toLowerCase()) ||
      (companyName && companyName !== tokenCheck.companyName)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const jobs = await prisma.auditJob.findMany({
    where: {
      status: "COMPLETED",
      clientEmail: tokenCheck.clientEmail,
      websiteUrl: tokenCheck.websiteUrl,
      market: tokenCheck.market,
      ...(tokenCheck.source === "qa-acceptance"
        ? { source: "qa-acceptance" }
        : { OR: [{ source: null }, { source: { not: "qa-acceptance" } }] }),
    },
    include: {
      queryResults:{select:{id:true,platform:true,query:true,response:true}},
      report: {
        select: {
          overallScore: true,
          visibilityScores: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  })

  const seen=new Set<string>()
  const points = jobs
    .filter(j=>{const origin=measurementOrigin(j.id,j.analysisSnapshot);if(!j.report||!compatibleMeasurements(tokenCheck,j)||seen.has(origin))return false;seen.add(origin);return true})
    .flatMap(j=>{
      const metrics=canonicalReportMetrics(j)
      if(!metrics.projection)return[]
      return [{id:j.id,tier:j.tier,createdAt:j.createdAt,completedAt:j.completedAt,overallScore:metrics.projection.overallScore,platformScores:metrics.projection.visibilityScores}]
    })

  return NextResponse.json({ points, total: points.length },{headers:{"Cache-Control":"private, no-store"}})
}
