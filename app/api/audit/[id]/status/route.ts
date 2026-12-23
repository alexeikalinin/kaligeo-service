import { auditFailure } from "@/lib/analysis/audit-failure"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  const job = await prisma.auditJob.findUnique({
    where: { id },
    select: {
      id: true,
      source: true,
      status: true,
      tier: true,
      companyName: true,
      createdAt: true,
      completedAt: true,
      errorMessage: true,
      // reportToken intentionally excluded — exposed only via email link
    },
  })

  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 })

  return NextResponse.json({
    id: job.id,
    status: job.status,
    tier: job.tier,
    companyName: job.companyName,
    createdAt: job.createdAt,
    completedAt: job.completedAt,
    errorMessage: job.status === "FAILED" ? Object.values(auditFailure(job.errorMessage)).join(". ") : null,
    providerDelay: ["PENDING","GENERATING_QUERIES","EXECUTING_QUERIES"].includes(job.status) && !!job.errorMessage?.startsWith("Ожидаем пополнения"),
    testRun: job.source === "qa-acceptance",
    // Report URL is delivered via email; do not expose here
    reportUrl: null,
  }, { headers: { "Cache-Control": "private, no-store" } })
}
