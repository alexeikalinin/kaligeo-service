import {financeData} from "./finance/data"
import {money} from "@/lib/billing/owner-finance"
import Operations from "./operations"
import { jobLabel } from "@/lib/job-label"
import { prisma } from "@/lib/prisma"
import Link from "next/link"
import { ConfirmPaymentButton } from "@/components/admin/ConfirmPaymentButton"
import { JobsTable } from "@/components/admin/JobsTable"
import { MarketTabs } from "@/components/admin/MarketTabs"

type MarketFilter = "all" | "ru" | "by"

import { businessStats, decision, isHistoricalTest } from "./stats"

const IN_PROGRESS_STATUSES = [
  "GENERATING_QUERIES",
  "EXECUTING_QUERIES",
  "ANALYZING",
  "GENERATING_REPORT",
  "DELIVERING",
]

interface Props {
  searchParams: Promise<{ market?: string; q?:string; page?:string }>
}

export default async function AdminPage({ searchParams }: Props) {
  const params = await searchParams
  const market: MarketFilter = params.market === "ru" || params.market === "by" ? params.market : params.market === "all" ? "all" : "by"
  const marketWhere = market === "all" ? {} : { market }

  const q = params.q?.trim().slice(0,120) ?? ""
  const page = Math.min(100000,Math.max(1,parseInt(params.page??"1",10)||1))
  const search = { contains:q,mode:"insensitive" as const }
  const archiveLink = (n:number)=>"/admin?"+new URLSearchParams({market,q,page:String(n)})+"#archive"
  const now = new Date()
  const local = new Date(now.getTime() + 3 * 3600000)
  const monthStart = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, -3))
  const todayStart = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), -3))
  const stuckThreshold = new Date(now.getTime() - 90 * 60 * 1000)

  const [jobs, counts, monthly, todayNew, stale, freemiumStats, reviewing, unpaid] = await Promise.all([
    prisma.auditJob.findMany({
      where: { ...marketWhere,...(q?{OR:[{id:search},{companyName:search},{websiteUrl:search},{clientEmail:search}]}:{}) },
      orderBy: [{ createdAt: "desc" },{id:"desc"}],
      skip:(page-1)*50,take: 51,
      select: { id:true, companyName:true, clientEmail:true, market:true, tier:true, status:true, quotedMinor:true, paidAt:true, createdAt:true, report: { select: { overallScore: true } } },
    }),
    prisma.auditJob.groupBy({
      by: ["status"],
      where: marketWhere,
      _count: { id: true },
    }),
    prisma.auditJob.findMany({
      where: {
        ...marketWhere, OR: [{ createdAt: { gte: monthStart } }, { paidAt: { gte: monthStart } }, { completedAt: { gte: monthStart } }],
      },
      select: { id:true, market:true, source:true, quotedMinor:true, tier:true, createdAt:true, paidAt:true, completedAt:true, status:true, subscriptionId:true, baselineJobId:true },
    }),
    prisma.auditJob.count({
      where: { ...marketWhere, createdAt: { gte: todayStart } },
    }),
    prisma.auditJob.findMany({
      where: {
        ...marketWhere,
        status: { in: IN_PROGRESS_STATUSES as ("GENERATING_QUERIES" | "EXECUTING_QUERIES" | "ANALYZING" | "GENERATING_REPORT" | "DELIVERING")[] },
        updatedAt: { lt: stuckThreshold },
      },
      select: { id: true, companyName: true, status: true, updatedAt: true },
    }),
    Promise.all([
      prisma.freemiumScan.count({ where: marketWhere }),
      prisma.freemiumScan.count({ where: { ...marketWhere, emailCaptured: { not: null } } }),
    ]).then(([total, withEmail]) => ({ total, withEmail })),
    prisma.auditJob.findMany({
      where: { ...marketWhere, status: {in:["GENERATING_QUERIES","GENERATING_REPORT"]} },
      select: { id:true, companyName:true, createdAt:true, tier:true, analysisSnapshot:true, source:true },
      orderBy: { createdAt:"asc" },
    }),
    prisma.auditJob.findMany({
      where:{...marketWhere,status:"PENDING_PAYMENT",paidAt:null},
      orderBy:{createdAt:"desc"},
      select:{id:true,market:true,companyName:true,clientEmail:true,tier:true,quotedMinor:true,createdAt:true,source:true},
    }),
  ])

  const queue = reviewing.map(j => ({ ...j, step: decision(j.analysisSnapshot) })).filter(j => j.step)
  const stuckJobs = stale.filter(j => !queue.some(q => q.id === j.id))
  const statsMap = Object.fromEntries(counts.map((c) => [c.status, c._count.id]))
  const total = counts.reduce((n,c) => n+c._count.id,0)
  const completed = statsMap["COMPLETED"] ?? 0
  const failed = statsMap["FAILED"] ?? 0
  const pendingPayment = statsMap["PENDING_PAYMENT"] ?? 0
  const inProgress = total - completed - failed - pendingPayment

  const stats = businessStats(monthly, monthStart, process.env.BY_TEST_JOB_ID)
  const period = now.toLocaleDateString("ru-RU", { month:"long", year:"numeric", timeZone:"Europe/Minsk" })

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h1 className="text-3xl font-bold">Заявки</h1>
        <div className="flex items-center gap-3">
          <Link
            href="/admin/funnel"
            className="px-4 py-2 text-sm text-[#6A6D75] border border-[#E5E5E1] rounded-lg hover:text-[#0F1115] hover:border-[#E5E5E1] transition-colors"
          >
            Аналитика →
          </Link>
          <Link
            href="/admin/submit"
            className="px-5 py-2.5 bg-[#C8F24A] text-[#0F1115] rounded-lg text-base font-semibold hover:bg-[#B9E437] transition-colors"
          >
            + Новый аудит
          </Link>
        </div>
      </div>

      <div className="mb-8">
        <MarketTabs current={market} />
      </div>

      <section className="mb-6 rounded-xl border border-[#CBD7A5] bg-[#F5FAE8] p-5">
        <h2 className="font-semibold text-lg">Ждут вашего утверждения · {queue.length}</h2>
        {!queue.length && <p className="text-sm mt-1">Сейчас нет карт, вопросов или отчётов для проверки.</p>}
        {queue.map(j => <div key={j.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#DDE5C8] pt-3">
          <div><p className="text-sm font-semibold tabular-nums">{jobLabel(j.id,j.createdAt)}</p><strong>{j.companyName} · {j.tier}</strong>{(isHistoricalTest(j.id) || j.id === process.env.BY_TEST_JOB_ID || j.source === "qa-acceptance") && " · Тест"}
          <p className="text-sm">{j.step===3?"Клиент ждёт отчёт":j.step === 1 ? "После утверждения карты подготовим вопросы" : "После одобрения вопросов начнётся опрос ИИ"}</p></div>
          <Link className="rounded-lg bg-[#C8F24A] px-4 py-3 font-semibold text-sm text-black" href={`/admin/question-review?job=${j.id}`}>{j.step===3?"Проверить отчёт":j.step === 1 ? "Проверить карту" : "Проверить вопросы"} →</Link>
        </div>)}
      </section>
      <div className="grid gap-3 mb-5">{(market==="all"?["by","ru"]:[market]).map(m=><Summary key={m} market={m} from={monthStart}/>)}</div>
      <Operations market={market}/>
      <h2 className="font-semibold mb-3">Продажи и аудиты · {period} · Минск</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Заявки",stats.created,"Созданы за месяц"],
          ["Конверсия в оплату",stats.conversion,`Оплачено ${stats.converted} из ${stats.created} новых заявок`],
          ["Первичные оплаты", stats.paid,"Без продлений"],
          ["Аудиты завершены",stats.done,"По дате завершения"],
        ].map(([label,value,hint]) => <div key={label} className="rounded-xl border border-[#E5E5E1] bg-white p-4">
          <p className="text-sm">{label}</p><p className="my-1 text-2xl font-bold">{value}</p><p className="text-xs text-[#555961]">{hint}</p>
        </div>)}
      </div>
      <p className="text-xs my-3 text-[#555961]">Без отмеченных тестов, пробных и автоматических повторных списаний. Продления учтены в финансовой сводке.</p>
      <h2 className="mt-6 mb-3 font-semibold">Все заявки за всё время · включая тесты и пробные</h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 mb-5">
        {[
          { label: "Всего",        value: total,          cls: "text-[#0F1115]" },
          { label: "Ждут оплаты", value: pendingPayment, cls: "text-[#4C6218]" },
          { label: "В работе",    value: inProgress - queue.length,     cls: "text-blue-700" },
          { label: "Завершено",   value: completed,      cls: "text-emerald-700" },
          { label: "Ошибок",      value: failed,         cls: "text-red-700" },
        ].map((s) => (
          <div key={s.label} className="bg-[#F2F1EB] rounded-xl p-5">
            <p className="text-sm text-[#6A6D75] mb-2">{s.label}</p>
            <p className={`text-4xl font-bold ${s.cls}`}>{s.value}</p>
          </div>
        ))}
      </div>

      <p className="mb-5 text-sm">Сегодня новых заявок — {todayNew} · <Link className="underline" href="/admin/leads">Оставили email — {freemiumStats.withEmail} из {freemiumStats.total} бесплатных сканов</Link></p>
      {/* Stuck jobs alert */}
      {stuckJobs.length > 0 && (
        <div className="mb-6 border border-red-800/50 bg-red-50 rounded-xl p-4">
          <p className="text-sm font-semibold text-red-700 mb-2">
            ⚠ Зависшие аудиты ({stuckJobs.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {stuckJobs.map((j) => {
              const minsAgo = Math.round((now.getTime() - j.updatedAt.getTime()) / 60000)
              return (
                <Link
                  key={j.id}
                  href={`/admin/jobs/${j.id}`}
                  className="text-xs px-3 py-1.5 bg-red-50 border border-red-800/40 rounded-lg text-red-700 hover:bg-red-50 transition-colors"
                >
                  {j.companyName} · {minsAgo} мин
                </Link>
              )
            })}
          </div>
        </div>
      )}

      {/* Pending payment — выделенный блок */}
      {pendingPayment > 0 && (
        <div className="mb-6 border border-yellow-800/50 rounded-xl overflow-x-auto">
          <div className="bg-[#C8F24A] px-4 py-2 flex items-center gap-2">
            <span className="text-[#4C6218] text-sm font-semibold">
              Ждут оплаты · {unpaid.length} · подтверждайте вручную только после сверки с банком
            </span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-[#6A6D75] border-b border-[#E5E5E1]">
                <th className="py-2 px-4">Компания</th>
                <th className="py-2 px-4">Email</th>
                <th className="py-2 px-4">Тариф</th>
                <th className="py-2 px-4">Заявка</th>
                <th className="py-2 px-4">Действие</th>
              </tr>
            </thead>
            <tbody>
              {unpaid
                .map((job) => (
                  <tr key={job.id} className="border-b border-[#E5E5E1]/50 bg-white">
                    <td className="py-3 px-4 text-[#0F1115] font-medium">{job.companyName}<div className="text-xs">{jobLabel(job.id,job.createdAt)}</div></td>
                    <td className="py-3 px-4 text-[#6A6D75] text-xs">{job.clientEmail}</td>
                    <td className="py-3 px-4 text-[#6A6D75] text-xs">{job.tier}</td>
                    <td className="py-3 px-4 text-[#6A6D75] text-xs">
                      {new Date(job.createdAt).toLocaleDateString("ru-RU", {
                        timeZone: "Europe/Minsk", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
                      })}
                    </td>
                    <td className="py-3 px-4">
                      {job.source==="qa-acceptance"||isHistoricalTest(job.id)||job.id===process.env.BY_TEST_JOB_ID?<span>Тест · ручная оплата отключена</span>:<ConfirmPaymentButton jobId={job.id} currentTier={job.tier} market={job.market} quotedMinor={job.quotedMinor} />}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {/* All jobs table */}
      <h2 className="mb-3 font-semibold">Архив заявок · страница {page}</h2>
      <form id="archive" className="flex flex-wrap gap-3 my-4" action="/admin#archive">
        <input type="hidden" name="market" value={market}/>
        <input name="q" maxLength={120} className="min-w-0 flex-1 border rounded-lg p-2" aria-label="Поиск по архиву" placeholder="Компания, сайт, email или ID" defaultValue={q}/>
        <button className="rounded-lg border px-4">Найти</button>
        {q&&<Link href={"/admin?market="+market+"#archive"}>Сбросить</Link>}
      </form>
      <JobsTable jobs={jobs.slice(0,50).map(j=>({...j, reviewStep:queue.find(q=>q.id===j.id)?.step}))} />
      <nav className="flex gap-4 my-4">{page>1&&<Link href={archiveLink(page-1)}>← Назад</Link>}{jobs.length>50&&<Link href={archiveLink(page+1)}>Далее →</Link>}</nav>
    </div>
  )
}

async function Summary({market,from}:{market:string;from:Date}){
 const {rows,summary:s,subs}=await financeData(market,{from,to:new Date()})
 const renewals=rows.filter(r=>r.subscriptionId&&(r.source==="renewal"||r.source==="renewal-pending"||r.baselineJobId)).length
 return <Link className="block rounded-xl bg-white border p-5 space-y-3" href={`/admin/finance?market=${market}`}>
 <strong>Финансы за месяц · {market.toUpperCase()} →</strong>
 <div className="grid sm:grid-cols-3 gap-3">{([["Выручка после возвратов",s.revenue],["Себестоимость",s.cost],["Прибыль по прямым затратам",s.profit]] as const).map(([label,n])=><div key={label} className="text-sm">{label}<div className="text-xl tabular-nums font-semibold">{money(n,market)}</div></div>)}</div>
 <p className="text-sm">Оплат {rows.length} · Подписок с оплатой {subs.size} · Продлений {renewals} {s.margin!==null&&` · Маржа ${s.margin}%`}</p>
 {!!s.unverified&&<p className="text-sm text-amber-800">Предварительно · требуют сверки {s.unverified}. {s.missing>0&&`Для ${s.missing} не хватает данных. Неполные итоги скрыты.`}</p>}</Link>
}
