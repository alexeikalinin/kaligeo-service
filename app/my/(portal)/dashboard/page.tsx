import {panelProgress} from "@/lib/report/panel-progress"
import { AuditFailureNotice } from "@/components/audit-failure-notice"
import { Metadata } from "next"
import { redirect } from "next/navigation"
import { headers } from "next/headers"
import { getClientSession } from "@/lib/client-session"
import { prisma } from "@/lib/prisma"
import { getTierConfig, type Tier } from "@/lib/gates"
import Link from "next/link"
import { marketFromHost } from "@/lib/market"
import MonitoringProgress from "./monitoring-progress"
import CommandHero from "@/components/portal/CommandHero"
import MetricPill from "@/components/portal/MetricPill"
import AuditCard from "@/components/portal/AuditCard"
import PlatformCoverageGrid from "@/components/portal/PlatformCoverageGrid"
import QuickActions from "@/components/portal/QuickActions"
import { hasPartialBasicAuditMarker } from "@/lib/report/partial-audit"

export const metadata: Metadata = {
  title: "Личный кабинет — KaliGEO",
}

export default async function DashboardPage() {
  const clientId = await getClientSession()
  if (!clientId) redirect("/my/login")

  const market = marketFromHost((await headers()).get("host"))

  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { companyName: true, email: true, displayName: true },
  })

  const jobs = await prisma.auditJob.findMany({
    where: { clientId, market, status: "COMPLETED", OR: [{ source: null }, { source: { not: "qa-acceptance" } }] },
    include: {
      report: {
        select: {
          overallScore: true,
          visibilityScores: true,
          weakPoints: true,
        },
      },
    },
    orderBy: { completedAt: "desc" },
    take: 10,
  })

  const [activeJobs, qaJobs, totalAudits] = await Promise.all([
    prisma.auditJob.findMany({ where: { clientId, market, status: { not: "COMPLETED" }, OR: [{ source: null }, { source: { not: "qa-acceptance" } }] }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.auditJob.findMany({ where: { clientId, market, source: "qa-acceptance" }, include: { report: { select: { overallScore: true } } }, orderBy: { createdAt: "desc" }, take: 12 }),
    prisma.auditJob.count({ where: { clientId, market, status: "COMPLETED", OR: [{ source: null }, { source: { not: "qa-acceptance" } }] } }),
  ])

  const latestJob = jobs[0]
  const previousJob = jobs.slice(1).find((job) => job.tier===latestJob?.tier && job.subscriptionId===latestJob?.subscriptionId && job.websiteUrl.replace(/\/$/, "") === latestJob?.websiteUrl.replace(/\/$/, ""))
  const latestReport = latestJob?.report
  const latestScore = latestReport?.overallScore ?? null
  const previousScore = previousJob?.report?.overallScore ?? null
  const delta = !latestJob?.subscriptionId && latestScore !== null && previousScore !== null ? latestScore - previousScore : null

  // Compute metrics from latest report
  type VisScore = { score: number; mentionCount: number; totalQueries: number; positiveCount?: number }
  const visScores = latestReport?.visibilityScores
    ? (latestReport.visibilityScores as Record<string, VisScore>)
    : null

  const mentionTotal = visScores ? Object.values(visScores).reduce((sum, value) => sum + value.mentionCount, 0) : 0
  const sentimentScore = visScores && mentionTotal > 0
    ? Math.round(Object.values(visScores).reduce((sum, value) => sum + (value.positiveCount ?? 0), 0) / mentionTotal * 100)
    : null
  const selectedPlatforms = latestJob ? (latestJob.selectedPlatforms.length ? latestJob.selectedPlatforms : getTierConfig(latestJob.tier as Tier).platforms) : []
  const platformCount = selectedPlatforms.length
  const coveredCount = visScores
    ? Object.values(visScores).filter((s) => s.mentionCount > 0).length
    : 0

  const today = new Date().toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  })

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "32px" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
        <div>
          <p style={{ margin: 0, fontSize: "11px", color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
            — Добро пожаловать
          </p>
          <h1
            style={{
              fontFamily: "var(--font-serif)",
              fontSize: "clamp(22px, 4vw, 30px)",
              fontWeight: 400,
              margin: "4px 0 0",
              color: "var(--ink)",
            }}
          >
            {client?.displayName || "Личный кабинет"}
          </h1>
        </div>
        <span style={{ fontSize: "12px", color: "var(--ink-3)", flexShrink: 0 }}>{today}</span>
      </div>

      {!latestJob && <Link className="block rounded-2xl border p-5 mb-6" href="/my/search">Подключить поисковую статистику сайта →</Link>}
      {latestJob&&<Link className="block rounded-2xl border p-5 mb-6" href={`/my/search?job=${latestJob.id}`}><strong>Поиск и журнал внедрения →</strong><p className="text-sm mt-1">Подключите Google и Яндекс, выберите задачу и отслеживайте результат после правки.</p></Link>}
      {await MonitoringProgress({clientId,market})}
      {/* CommandHero or empty state */}
      {latestJob && latestScore !== null ? (
        <CommandHero
          score={latestScore}
          delta={delta}
          jobId={latestJob.id}
          reportToken={latestJob.reportToken}
          companyName={latestJob.companyName}
          weakPoints={latestReport?.weakPoints as { title: string; description: string }[] | null}
        />
      ) : activeJobs.length > 0 ? (
        <p className="text-sm">Ваш заказ принят. Текущий статус показан ниже; создавать новый заказ не нужно.</p>
      ) : (
        <EmptyHero />
      )}

      {/* Metric pills — only when there's data */}
      {latestJob && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "12px" }}>
          <MetricPill
            label="Платформы охвачены"
            value={`${coveredCount}/${platformCount}`}
            sub={coveredCount < platformCount ? `${platformCount - coveredCount} пробела` : "Все активны"}
            accent={coveredCount === platformCount}
          />
          <MetricPill
            label="Последний результат"
            value={latestScore !== null ? `${latestScore}` : "—"}
            sub={delta !== null ? (delta === 0 ? "Без изменений" : delta > 0 ? `↑ +${delta} за аудит` : `↓ ${delta} за аудит`) : latestJob?.subscriptionId ? "Динамика в мониторинге" : "Первый аудит"}
            accent={latestScore !== null && latestScore >= 60}
          />
          {sentimentScore !== null && (
            <MetricPill
              label="Тональность"
              value={sentimentScore >= 60 ? "Позитив" : sentimentScore >= 30 ? "Нейтраль" : "Негатив"}
              sub={`${sentimentScore}% положительных упоминаний`}
              accent={sentimentScore >= 60}
            />
          )}
          <MetricPill
            label="Аудитов всего"
            value={`${totalAudits}`}
            sub={jobs.length > 1 ? "Сравнение доступно" : "Следующий покажет динамику"}
          />
        </div>
      )}

      {/* Platform coverage */}
      {latestJob && (
        <section>
          <SectionTitle>Охват платформ</SectionTitle>
          <PlatformCoverageGrid
            selectedPlatforms={selectedPlatforms}
            coveredPlatforms={
              visScores
                ? Object.entries(visScores)
                    .filter(([, s]) => s.mentionCount > 0)
                    .map(([k]) => k)
                : []
            }
          />
        </section>
      )}

      {/* Audit list */}
      {jobs.length > 0 && (
        <section>
          <SectionTitle>Мои аудиты</SectionTitle>
          <div
            style={{
              borderRadius: "var(--radius-lg)",
              border: "1px solid var(--rule)",
              overflow: "hidden",
            }}
          >
            {jobs.map((job, i) => {
              const baseline=job.baselineJobId&&job.subscriptionId?jobs.find(b=>b.id===job.baselineJobId&&b.subscriptionId===job.subscriptionId&&b.websiteUrl===job.websiteUrl):undefined
              const progress=panelProgress(job.analysisSnapshot,baseline?.analysisSnapshot)
              const score = job.report?.overallScore ?? 0
              const prevScore = jobs.slice(i + 1).find((older) => older.tier===job.tier && older.subscriptionId===job.subscriptionId && older.websiteUrl.replace(/\/$/, "") === job.websiteUrl.replace(/\/$/, ""))?.report?.overallScore ?? null
              const d = !job.subscriptionId && prevScore !== null ? score - prevScore : null
              return (
                <div key={job.id}><AuditCard
                  key={job.id}
                  jobId={job.id}
                  reportToken={job.reportToken}
                  companyName={job.companyName}
                  websiteUrl={job.websiteUrl}
                  score={score}
                  delta={d}
                  tier={job.tier}
                  completedAt={job.completedAt}
                  isLatest={i === 0}
                />
                {progress&&<div className="px-5 pb-3 text-sm">
                  <p><strong>Устойчивость ответов</strong> · по {progress.trials} замера на вопрос и модель</p>
                  <p>Полных серий — {progress.full} из {progress.expected}. В {progress.mixed} из них бренд называли только иногда.</p>
                  {progress.matched>0&&<p>Из {progress.matched} сопоставимых серий чаще называли бренд в {progress.up}, реже — в {progress.down}. Остальные без изменения.</p>}
                  <a className="underline" href={`/api/report/${job.id}/download-pptx?token=${job.reportToken}&format=xlsx`}>Задачи, источники и повторы в Excel</a>
                </div>}
                <Link href={`/my/audits/${job.id}?chat=1`} className="inline-block px-5 pb-3 underline text-sm">AI-консультант и история переписки →</Link></div>
              )
            })}
          </div>
        </section>
      )}

      {activeJobs.length > 0 && <section>
        <SectionTitle>Текущие заказы</SectionTitle>
        <div className="space-y-3">{activeJobs.map(job => <Link key={job.id} href={hasPartialBasicAuditMarker(job)?`/my/audits/${job.id}`:`/audit/${job.id}`} className="block border rounded-lg p-4" style={{ borderColor: "var(--rule)" }}>
          {job.companyName} · {job.tier} · {hasPartialBasicAuditMarker(job)?"Частичный аудит — открыть полученные ответы":job.status === "FAILED" ? "Ошибка выполнения — повторная оплата не нужна" : job.status === "PENDING_PAYMENT" ? "Ожидает оплаты" : "Выполняется"}
          {job.status === "FAILED"&&!hasPartialBasicAuditMarker(job) && <AuditFailureNotice message={job.errorMessage} />}
        </Link>)}</div>
      </section>}
      {qaJobs.length > 0 && <section>
        <SectionTitle>Тестовые аудиты — без оплаты</SectionTitle>
        <p className="text-sm mb-3">Проверка тарифов. Эти запуски не являются покупками и не входят в статистику обычных аудитов.</p>
        <div className="space-y-3">{qaJobs.map(job => <Link key={job.id} href={job.status === "COMPLETED"||hasPartialBasicAuditMarker(job) ? `/my/audits/${job.id}` : `/audit/${job.id}`} className="block border rounded-lg p-4" style={{ borderColor: "var(--rule)" }}>
          {job.companyName} · {job.tier} · {hasPartialBasicAuditMarker(job)?"Частичный аудит — открыть полученные ответы":job.status === "COMPLETED" ? `${job.report?.overallScore ?? "—"}/100 — открыть отчёт` : job.status === "FAILED" ? "Ошибка проверки" : job.status === "PENDING" ? "Ожидает запуска" : "Проверка выполняется"}
          {job.status === "FAILED"&&!hasPartialBasicAuditMarker(job) && <AuditFailureNotice message={job.errorMessage} />}
        </Link>)}</div>
      </section>}

      {/* Quick actions */}
      {jobs.length > 0 && <QuickActions hasAudits clientEmail={client?.email ?? ""} />}
    </div>
  )
}

function EmptyHero() {
  return (
    <div
      style={{
        background: "var(--bone-2)",
        borderRadius: "var(--radius-lg)",
        padding: "52px 32px",
        textAlign: "center",
        border: "1px dashed var(--rule)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "24px",
      }}
    >
      <div>
        <p
          style={{
            fontFamily: "var(--font-serif)",
            fontSize: "22px",
            fontWeight: 400,
            margin: "0 0 8px",
            color: "var(--ink)",
          }}
        >
          Аудитов ещё нет
        </p>
        <p style={{ fontSize: "14px", color: "var(--ink-3)", margin: 0 }}>
          Выберите тариф для полного аудита. Результаты и история будут доступны здесь.
        </p>
      </div>


      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", justifyContent: "center" }}>
        <a
          href="/pricing"
          style={{
            display: "inline-block",
            background: "transparent",
            color: "var(--ink-2)",
            borderRadius: "var(--radius-md)",
            padding: "10px 20px",
            fontSize: "14px",
            fontWeight: 500,
            textDecoration: "none",
            border: "1px solid var(--rule)",
          }}
        >
          Выбрать тариф
        </a>
        <a
          href="/tools/domain-check"
          style={{
            display: "inline-block",
            background: "transparent",
            color: "var(--ink-2)",
            borderRadius: "var(--radius-md)",
            padding: "10px 20px",
            fontSize: "14px",
            fontWeight: 500,
            textDecoration: "none",
            border: "1px solid var(--rule)",
          }}
        >
          Бесплатная проверка домена
        </a>
      </div>
    </div>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2
      style={{
        fontFamily: "var(--font-mono)",
        fontSize: "11px",
        letterSpacing: "0.08em",
        textTransform: "uppercase",
        color: "var(--ink-3)",
        margin: "0 0 12px",
      }}
    >
      — {children}
    </h2>
  )
}
