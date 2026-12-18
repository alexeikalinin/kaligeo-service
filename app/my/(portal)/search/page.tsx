import { headers } from "next/headers"
import { redirect, notFound } from "next/navigation"
import { getClientSession } from "@/lib/client-session"
import { marketFromHost } from "@/lib/market"
import { prisma } from "@/lib/prisma"
import { originOf, type Snapshot } from "@/lib/search/stats"
import { outcome } from "@/lib/implementation/outcome"
import { config } from "@/lib/search/connect"
import { readJournal, enabled } from "@/lib/implementation/journal"
import { monthlyProgress } from "@/lib/report/monthly-progress"
import Workspace from "./workspace"
export const metadata = {
  title: "Поиск и журнал внедрения | KaliGEO",
  robots: { index: false, follow: false },
}
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ job?: string; status?: string }>
}) {
  const { job, status } = await searchParams,
    clientId = await getClientSession()
  if (!clientId) redirect("/my/login")
  const market = marketFromHost((await headers()).get("host"))
  const scope = {
    market,
    clientId,
    status: "COMPLETED" as const,
    OR: [{ source: null }, { source: { not: "qa-acceptance" } }],
  }
  const select = {
    id: true,
    websiteUrl: true,
    companyName: true,
    completedAt: true,
    tier: true,
    subscriptionId: true,
    selectedPlatforms: true,
    analysisSnapshot: true,
    generatedQueries: true,
    queryResults: { select: { query: true, platform: true, response: true, createdAt: true } },
  }
  const current = await prisma.auditJob.findFirst({
    where: { ...scope, ...(job ? { id: job } : {}) },
    orderBy: { completedAt: "desc" },
    select,
  })
  if (!current?.completedAt) notFound()
  const site = originOf(current.websiteUrl)
  const [sites, connections, records, previous] = await Promise.all([
    prisma.auditJob.findMany({
      where: scope,
      orderBy: { completedAt: "desc" },
      distinct: ["websiteUrl"],
      select: { id: true, websiteUrl: true },
    }),
    prisma.searchConnection.findMany({
      where: { clientId, market, site },
      select: { provider: true, property: true, snapshot: true, syncedAt: true },
    }),
    enabled()
      ? prisma.auditJob.findMany({
          where: {
            ...scope,
            websiteUrl: current.websiteUrl,
            OR: undefined,
            AND: [{ OR: scope.OR }, { OR: [{ id: current.id }, { implementationJournal: { isNot: null } }] }],
          },
          orderBy: { completedAt: "desc" },
          select: { id: true, completedAt: true, implementationJournal: { select: { data: true } } },
        })
      : [],
    current.subscriptionId
      ? prisma.auditJob.findFirst({
          where: {
            ...scope,
            websiteUrl: current.websiteUrl,
            subscriptionId: current.subscriptionId,
            tier: current.tier,
            completedAt: { lt: current.completedAt },
          },
          orderBy: { completedAt: "desc" },
          select,
        })
      : null,
  ])
  const progress = monthlyProgress(current, previous ?? undefined)
  const journals = records.map((r) => ({
    job: r.id,
    date: r.completedAt?.toISOString().slice(0, 10),
    journal: readJournal(r.implementationJournal?.data),
  }))
  const outcomes = Object.fromEntries(
    journals.flatMap((j) => j.journal.tasks.map((t) => [t.id, outcome(t, current)])),
  )
  return (
    <Workspace
      outcomes={outcomes}
      key={current.id}
      job={current.id}
      url={current.websiteUrl}
      sites={sites}
      status={status}
      progress={progress}
      journals={journals}
      sources={(["google", "yandex"] as const).map((provider) => {
        const r = connections.find((x) => x.provider === provider)
        return {
          provider,
          ready: !!config(provider),
          property: r?.property,
          synced: r?.syncedAt.toISOString(),
          stats: r?.snapshot as Snapshot | undefined,
        }
      })}
    />
  )
}
