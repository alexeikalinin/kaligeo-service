import {coverageProposal} from "@/lib/coverage/approval"
import "./review.css"
import Final from "./final"
import { jobLabel } from "@/lib/job-label"
import { decision } from "../stats"
import Link from "next/link"
import { AuditFailureNotice } from "@/components/audit-failure-notice"
import type { QuestionCard } from "@/lib/questions/question-cards"
import type { BusinessMap } from "@/lib/questions/business-map"
import { prisma } from "@/lib/prisma"
import MapEditor from "./map-editor"
import Editor from "./editor"
import ReviewWorkspace from "./review-workspace"

export default async function QuestionReviewPage({ searchParams }: { searchParams: Promise<{ job?: string;invalid?:string;saved?:string }> }) {
  const { job: selected,invalid,saved } = await searchParams
  const jobs = await prisma.auditJob.findMany({
    where: selected ? { id: selected } : { status:{in:["GENERATING_QUERIES","GENERATING_REPORT"]} },
    select: { id:true, status:true, createdAt:true, tier:true, companyName:true, market:true,
      source:true,baselineJobId:true,websiteUrl:true, errorMessage:true, analysisSnapshot:true, generatedQueries:true },
    orderBy: { createdAt: "asc" },
  })
  if (!selected) {
    const waiting = jobs.filter(j => decision(j.analysisSnapshot))
    return <main className="space-y-4">
      <h1 className="text-2xl font-semibold">На утверждение · {waiting.length}</h1>
      <p className="text-sm">Сначала самые ранние заявки. Номер совпадает с сообщением в Telegram.</p>
      {!waiting.length && <p>Нет заявок, требующих решения.</p>}
      {waiting.map(j => <Link key={j.id} className="flex flex-wrap justify-between items-center gap-3 p-5 rounded-xl border bg-white" href={`/admin/question-review?job=${j.id}`}>
        <div><strong>{j.companyName} · {j.tier} · {j.market.toUpperCase()}</strong><p className="text-sm mt-1">{jobLabel(j.id,j.createdAt)}</p></div>
        <span className="rounded-lg bg-[#C8F24A] px-4 py-3 text-sm font-semibold">{decision(j.analysisSnapshot)===3?"Проверить отчёт":decision(j.analysisSnapshot)===1?"Проверить карту":"Проверить вопросы"} →</span>
      </Link>)}
      <Link className="block underline" href="/admin">Все заявки и ошибки →</Link>
    </main>
  }
  const current = jobs[0]
  if (!current) return <Link href="/admin">Заявка не найдена · К списку заявок →</Link>
  if(current.status==="GENERATING_REPORT"&&decision(current.analysisSnapshot)===3)return <Final id={current.id} invalid={invalid} saved={saved}/>
  if (!["GENERATING_QUERIES","FAILED"].includes(current.status)) {
    const done = current.status === "COMPLETED"
    const pending = current.status === "PENDING_PAYMENT" || current.status === "PENDING"
    return <section className="space-y-4">
      <Link href="/admin/question-review" className="underline">← На утверждение</Link>
      <h1 className="text-2xl font-semibold">{current.companyName} · {current.tier}</h1>
      <p>{jobLabel(current.id,current.createdAt)}</p>
      <p>{done?"Аудит завершён.":pending?"Сейчас подтверждение не требуется.":"Вопросы утверждены. Аудит выполняется."}</p>
      <Link className="inline-block rounded-lg bg-[#C8F24A] px-4 py-3 font-semibold" href={`/admin/jobs/${current.id}${done?"/report":""}`}>{done?"Открыть отчёт":"Проверить статус"} →</Link>
    </section>
  }
  const pendingMaps = jobs.filter(job => ((job.analysisSnapshot as Record<string, unknown> | null)?.businessMapReview as { state?: string } | undefined)?.state === "pending").length
  return <div className="review-dashboard space-y-8">
    <Link href="/admin" className="text-sm underline">← К заявкам и показателям</Link>
    <Link className="ml-4 text-sm underline" href="/admin/question-review">Очередь утверждения</Link><header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs uppercase tracking-widest text-[#3A4A13]">Контроль качества аудитов</p><h1 className="mt-2 text-3xl font-semibold">Утверждение аудита</h1><p className="mt-3 max-w-2xl text-sm text-[#6A6D75]">Сначала согласуйте бизнес и аудитории. Затем проверьте вопросы. Опрос ИИ начнётся только после утверждения списка вопросов.</p></div><div className="flex gap-3 text-sm"><span className="rounded-lg border border-[#E5E5E1] px-4 py-3">Карты на проверке <strong className="ml-2 text-[#3A4A13]">{pendingMaps}</strong></span><span className="rounded-lg border border-[#E5E5E1] px-4 py-3">Ошибки <strong className="ml-2 text-red-700">{jobs.filter(j => j.status === "FAILED").length}</strong></span></div></header>
    {!jobs.length && <div className="rounded-xl border border-[#E5E5E1] p-8 text-[#6A6D75]">{selected ? <Link href={`/admin/jobs/${encodeURIComponent(selected)}`}>Сейчас подтверждение не требуется. Посмотреть статус →</Link> : "Нет аудитов, ожидающих проверки."}</div>}
    {jobs.map(job => {
      const snapshot = (job.analysisSnapshot ?? {}) as Record<string, unknown>
      const review = snapshot.questionReview as { hash: string; notes?: string; state: string } | undefined
      const mapReview = snapshot.businessMapReview as { state: string; hash: string; notes?: string } | undefined
      return <section key={job.id} className="space-y-5">
        <div className="flex flex-wrap justify-between gap-3 border-b border-[#E5E5E1] pb-4"><div><p className="mb-2 text-sm font-semibold">{jobLabel(job.id,job.createdAt)}</p><h2 className="text-2xl font-semibold">{job.companyName} <span className="ml-2 rounded-md bg-[#F2F1EB] px-2 py-1 text-xs font-normal">{job.tier}</span></h2><a href={job.websiteUrl} target="_blank" rel="noreferrer" className="mt-2 block text-sm text-[#6A6D75] underline">{job.websiteUrl}</a></div><Link className="self-center text-sm text-[#6A6D75] underline" href={`/admin/jobs/${job.id}`}>Открыть задание</Link></div>
        {job.status === "FAILED" && <div className="rounded-xl border border-red-200 bg-red-50 p-4"><AuditFailureNotice message={job.errorMessage}/></div>}
        {job.status !== "FAILED" && (mapReview?.state === "pending" || review?.state === "pending") && <div className="rounded-xl bg-[#F0F7DA] p-4 text-sm">
          {mapReview?.state === "pending" ? "Проверьте направления бизнеса и аудитории. Утверждение карты запустит подготовку вопросов." : "Проверьте вопросы и исправьте замечания. После одобрения начнётся опрос ИИ."}

        </div>}
        <ReviewWorkspace finalCheck={job.market==="by"&&!job.baselineJobId&&!job.tier.startsWith("MONITOR_")&&job.source!=="trial"} key={String(mapReview?.state==="approved")} questionsApproved={review?.state==="approved"} jobId={job.id} mapApproved={mapReview?.state==="approved"} questionsReady={!!review&&["pending","approved"].includes(review.state)} failed={job.status==="FAILED"} startedAt={(snapshot.questionPreparation as {queuedAt?:string}|undefined)?.queuedAt}
          mapPanel={snapshot.businessMap&&mapReview?<MapEditor id={job.id} initial={snapshot.businessMap as BusinessMap} version={mapReview.hash} initialNotes={mapReview.notes??""}/>:<p className="text-sm text-[#6A6D75]">Карта бизнеса ещё не подготовлена.</p>}
          questionsPanel={review?.state==="approved"?<Link className="block rounded-xl bg-[#F0F7DA] p-5 font-semibold" href={`/admin/jobs/${job.id}`}>Вопросы утверждены · Проверить запуск →</Link>:review?<div className="rounded-xl border border-[#E5E5E1] p-5 space-y-4"><h3 className="text-xl font-semibold">Проверка вопросов</h3><p className="text-sm text-[#6A6D75]">Проверьте формулировки перед опросом ИИ.</p><Editor tier={job.tier} proposal={coverageProposal(snapshot,job.generatedQueries)} id={job.id} queries={(job.generatedQueries??[]) as string[]} version={review.hash} initialNotes={review.notes??""} initialCards={(snapshot.questionCards??[]) as QuestionCard[]}/></div>:null}/>

      </section>
    })}
  </div>
}
