import { redirect } from "next/navigation"
import { headers } from "next/headers"
import { getClientSession } from "@/lib/client-session"
import { prisma } from "@/lib/prisma"
import { marketFromHost } from "@/lib/market"
import { partialBasicAudit } from "@/lib/report/partial-audit"

interface Props {
  searchParams?:Promise<{chat?:string}>
  params: Promise<{ id: string }>
}

export default async function AuditRedirectPage({ params,searchParams }: Props) {
  const clientId = await getClientSession()
  if (!clientId) redirect("/my/login")

  const { id } = await params
  const market = marketFromHost((await headers()).get("host"))

  const job = await prisma.auditJob.findFirst({
    where: { id, clientId, market },
    include: {queryResults:true},
  })

  if (!job) redirect("/my/dashboard")

  if (job.status !== "COMPLETED"&&!partialBasicAudit(job)) redirect(`/audit/${id}`)

  redirect(`/report/${id}?token=${job.reportToken}${(await searchParams)?.chat==="1"?"#consultant":""}`)
}
