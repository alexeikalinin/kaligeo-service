import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { matchesAdminSession } from "@/lib/admin-auth"
import { prisma } from "@/lib/prisma"

type Snapshot = {
  slot:string; measured:string; total:number; matched:number; discovery:number
  mentions:number; direct:number; named:number; search:number; found:number
  stable:number; questions:number; links:number; systems:Record<string,[number,number]>
}
const slots = ["2026-12-23","2027-01-22","2027-02-22","2027-03-22"]
const labels:Record<string,string> = { CHATGPT:"OpenAI", GEMINI:"Gemini", PERPLEXITY:"Perplexity",
  DEEPSEEK:"DeepSeek", YANDEXGPT:"YandexGPT", GIGACHAT:"GigaChat", ALISA:"YandexGPT Lite", GROK:"Grok" }
const date = (d:string)=>d.split("-").reverse().join(".")
const pct = (s:Snapshot)=>s.discovery ? (100*s.mentions/s.discovery).toLocaleString("ru-RU",{maximumFractionDigits:2})+"%" : "—"
const counts = (n:number,d:number)=>d ? n+" / "+d : "—"

export default async function Experiment(){
  if(!matchesAdminSession((await cookies()).get("admin_session")?.value)) redirect("/admin/login")
  const [results,leads,checks] = await Promise.all([
    prisma.$queryRaw<{summary:Snapshot}[]>`SELECT summary FROM "KaliGeoExperiment" ORDER BY slot`,
    prisma.lead.count({where:{source:"research-2026"}}),
    prisma.freemiumScan.count({where:{source:"domain-check"}})
  ])
  const rows=results.map(r=>r.summary)
  const last=rows.at(-1)
  if(!last) return <main className="p-8">Декабрьский замер пока не загружен.</main>
  const periods=slots.map(slot=>rows.find(r=>r.slot===slot))
  const metrics=[
    ["Без подсказки",pct(last),counts(last.mentions,last.discovery)+" ответов с названием"],
    ["Ссылки на свой сайт",String(last.links),"ответов со ссылкой из "+last.matched],
    ["Устойчивые упоминания",String(last.stable),"пар «вопрос и модель» с 3–5 попаданиями"],
    ["Охват вопросов",String(last.questions),"из 48 вопросов без названия"]
  ]
  return <main className="mx-auto max-w-6xl px-4 py-10 sm:px-8 space-y-8">
    <header>
      <p className="text-sm font-semibold">KaliGEO · 23 декабря 2026 — 22 марта 2027</p>
      <h1 className="my-3 text-3xl font-semibold tracking-tight">Как меняется видимость kaligeo.by</h1>
      <p>Последний замер {date(last.measured)}. Получено {last.total} из 2 006 ответов. Сопоставимы с декабрём {last.matched}.</p>
    </header>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{metrics.map(([label,value,detail])=>
      <section key={label} className="rounded-2xl border border-[#deded9] bg-white p-5 first:bg-[#ffda74]">
        <h2 className="text-sm font-medium">{label}</h2><p className="my-3 text-4xl font-semibold">{value}</p><p className="text-sm">{detail}</p>
      </section>)}</div>
    <section className="rounded-2xl border border-[#deded9] bg-white p-5">
      <h2 className="text-xl font-semibold">Упоминания без подсказки</h2>
      <p className="mt-2 text-sm">Каждый месяц 22-го в 21:30 по Минску. Длина полосы показывает долю ответов с названием среди сопоставимых ответов.</p>
      {slots.map((slot,i)=>{
        const s=periods[i]
        return <div key={slot} className="mt-5 grid gap-2 sm:grid-cols-[115px_1fr_180px] sm:items-center">
          <strong>{date(s?.measured??slot)}</strong>
          <div className="h-3 overflow-hidden rounded-full bg-[#f0f1eb]">{s && s.discovery>0 && <div className="h-full bg-[#648316]" style={{width:100*s.mentions/s.discovery+"%"}}/>}</div>
          <span className="text-sm">{s ? pct(s)+" · "+counts(s.mentions,s.discovery) : Date.now()>Date.parse(slot+"T21:30:00+03:00")?"Нет данных":"Запланировано"}</span>
        </div>
      })}
    </section>
    <section><h2 className="mb-4 text-xl font-semibold">Что изменилось по системам</h2>
      <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-sm">
        <thead><tr><th className="p-3">Ответы с названием / всего</th>{slots.map((slot,i)=><th className="p-3" key={slot}>{date(periods[i]?.measured??slot)}</th>)}</tr></thead>
        <tbody>{[...Object.keys(labels),"Прямой вопрос о бренде","Поиск OpenAI","Ссылки на свой домен","Сопоставимо из 2 006"].map((id,i)=>
          <tr key={id} className="border-t border-[#deded9]"><td className="p-3 font-medium">{labels[id]??id}</td>
            {periods.map((s,k)=><td key={k} className="p-3">{!s?"—":i===8?counts(s.named,s.direct):i===9?counts(s.found,s.search):i===10?counts(s.links,s.matched):i===11?s.matched:s.systems[id]?counts(...s.systems[id]):"—"}</td>)}
          </tr>)}</tbody>
      </table></div>
      <p className="mt-3 text-sm">Прочерк означает отсутствие сопоставимых данных. Версии моделей сверяем с декабрём. Повтор названия в прямом ответе не подтверждает точность описания или рекомендацию.</p>
    </section>
    <section className="rounded-2xl bg-[#eeefe9] p-6 space-y-3"><h2 className="text-xl font-semibold">Что внедрили и что проверяем</h2>
      <p>23 декабря уточнили методику на главной, связали статьи с примером замера и разделили диагностику и заказ. В январе проверяем первые упоминания, в феврале их повторяемость, в марте подводим итог.</p>
      <p>За всё время заявок на руководство — {leads}. Запусков проверки упоминаний из диагностики — {checks}. Учитываются и собственные тесты. Это не число посетителей или продаж.</p>
      <a href="/guides/geo-audit-example" className="inline-block underline">Открыть публичный разбор →</a>
    </section>
  </main>
}
