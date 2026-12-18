import { deleteDrafts, ProtectedAudit, protectedMessage } from "@/lib/audit-retention"
import {aspectSentimentEnabled,aspectSentimentMetrics} from "@/lib/analysis/aspect-sentiment-metrics"
import { matchesAdminSession } from "@/lib/admin-auth"
import { factualOperatorScope } from "@/lib/facts/operator-scope"
import { factualAuditEnabled } from "@/lib/facts/service"
import { competitiveGapsEnabled } from "@/lib/competitive-gaps/service"
/**
 * DELETE /api/admin/jobs/[id]
 * Deletes an audit job (admin only). Used for cleanup of test jobs.
 */
import {auditFailure} from "@/lib/analysis/audit-failure"
import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { prisma } from "@/lib/prisma"

async function isAuthed(): Promise<boolean> {
  const cookieStore = await cookies()
  return !!process.env.ADMIN_SESSION_TOKEN && matchesAdminSession(cookieStore.get("admin_session")?.value)
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params

  const job = await prisma.auditJob.findUnique({ where: { id } })
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 })

  try {
    const deleted = await deleteDrafts([id])
    return NextResponse.json({ ok: true, deleted })
  } catch (error) {
    if (error instanceof ProtectedAudit) return NextResponse.json({error:protectedMessage},{status:409})
    throw error
  }
}

/** Protected job details; report credentials never enter the public status response. */
export async function GET(_req:NextRequest,{params}:{params:Promise<{id:string}>}){
 if(!(await isAuthed()))return NextResponse.json({error:"Unauthorized"},{status:401})
 const {id}=await params
 const job=await prisma.auditJob.findUnique({where:{id},select:{id:true,status:true,tier:true,source:true,companyName:true,niche:true,clientEmail:true,websiteUrl:true,errorMessage:true,createdAt:true,completedAt:true,analysisSnapshot:true,generatedQueries:true,selectedPlatforms:true,competitors:true,report:{select:{id:true}}}})
 if(!job)return NextResponse.json({error:"Not found"},{status:404})
 const {analysisSnapshot,...details}=job
 const scope=factualOperatorScope({status:job.status,analysisSnapshot},factualAuditEnabled())
 const aspectEnabled=aspectSentimentEnabled()
 const answers=scope.available||aspectEnabled?await prisma.queryResult.findMany({where:{jobId:id},select:{id:true,platform:true,query:true,response:true,createdAt:true}}):[]
 const factualUi=scope.available?{...scope,answers}:scope
 const aspectUi=aspectEnabled?aspectSentimentMetrics({...job,queryResults:answers}):undefined
 return NextResponse.json({...details,awaitingReport:(analysisSnapshot as {finalReview?:{state:string}}|null)?.finalReview?.state==="pending",generatedQueries:undefined,selectedPlatforms:undefined,competitors:undefined,factualUi,aspectUi,competitiveGapsUi:competitiveGapsEnabled(),errorMessage:job.status==="FAILED"?Object.values(auditFailure(job.errorMessage)).join(". "):null,reportUrl:job.status==="COMPLETED"&&job.report?`/admin/jobs/${id}/report`:null},{headers:{"Cache-Control":"private, no-store"}})
}
