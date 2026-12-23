import {qualityControl} from "@/lib/report/quality-control"
import {decisionBrief} from "@/lib/report/decision-brief"
import {ReleaseControls} from "./release-controls"
import {cookies} from "next/headers"
import {redirect} from "next/navigation"
import {tasks} from "@trigger.dev/sdk/v3"
import {prisma} from "@/lib/prisma"
import {jobLabel} from "@/lib/job-label"
import {checkedMatrix,draftWithDomains} from "@/lib/report/final-review"
import {basicAnalysisForJob} from "@/lib/report/basic-report"
import {isBrandQuestion} from "@/lib/analysis/query-methodology"
import {reportDelivery} from "@/lib/report/report-delivery"

async function decide(id:string,revision:number,data:FormData){
 "use server"
 const secret=process.env.ADMIN_SESSION_TOKEN
 if(!secret||(await cookies()).get("admin_session")?.value!==secret)throw Error("Нет доступа")
 const approve=data.get("intent")==="release"
 const link="/admin/question-review?job="+encodeURIComponent(id)
 let next=revision
 try{
 await prisma.$transaction(async tx=>{
  const job=await tx.auditJob.findUniqueOrThrow({where:{id},include:{queryResults:true,report:true}})
  if(approve&&qualityControl(job.analysisSnapshot)?.critical.length)throw Error("verify")
  const old=draftWithDomains(job)
  if(job.market!=="by"||job.status!=="GENERATING_REPORT"||!job.report||old?.state!=="pending"||revision!==old.revision)throw Error("stale")
  const sources=Object.fromEntries(old.candidates.flatMap(c=>{
    const source=String(data.get("url:"+c.name)??"").trim()
    if(!source)return []
    if(source.length>400||new URL(source).hostname.replace(/^www\./,"")===new URL(job.websiteUrl).hostname.replace(/^www\./,""))throw Error("source")
    return [[c.name,source]]
  }))
  const summary=String(data.get("summary")??"").trim().slice(0,480)
  const actions=[0,1,2].map(i=>String(data.get("action"+i)??"").trim().slice(0,540))
  if(approve&&(!summary||!revision||summary!==old.summary||JSON.stringify(actions)!==JSON.stringify(old.actions)||JSON.stringify(Object.entries(sources).sort())!==JSON.stringify(Object.entries(old.sources).sort())||!data.has("verified")||reportDelivery(job).payload.state!=="measured"))throw Error("verify")
  const review={...old,sources,summary,actions,revision:revision+1,...(approve?{state:"approved" as const,approvedAt:new Date().toISOString()}:{})}
  const matrix=checkedMatrix(review)
  if(matrix.length>3)throw Error("limit")
  const changed=await tx.auditJob.updateMany({where:{id,status:"GENERATING_REPORT",updatedAt:job.updatedAt},data:{analysisSnapshot:JSON.parse(JSON.stringify({...job.analysisSnapshot as object,finalReview:review})),...(approve?{status:"DELIVERING" as const}:{})}})
  if(!changed.count)throw Error("stale")
  await tx.report.update({where:{jobId:id},data:{competitorMatrix:matrix}})
  next=review.revision
 })
 }catch{redirect(link+"&invalid=1")}
 if(!approve)redirect(link+"&saved=1")
 await tasks.trigger("deliver-reviewed-report",{jobId:id,revision:next},{idempotencyKey:"release-"+id+"-"+next})
 redirect("/admin/jobs/"+id)
}
export default async function Final({id,invalid,saved}:{id:string;invalid?:string;saved?:string}){
 const job=await prisma.auditJob.findUniqueOrThrow({where:{id},include:{report:true,queryResults:true}})
 const r=draftWithDomains(job)
 if(!r||r.state!=="pending")return <a href={"/admin/jobs/"+id}>К статусу отправки</a>
 const a=basicAnalysisForJob(job)
 const gate=qualityControl(job.analysisSnapshot)
 const brief=decisionBrief(job,reportDelivery(job).payload)
 return <main className="mx-auto max-w-4xl space-y-5 pb-20">
 <a href="/admin">← Все заявки</a>
 <h1 className="text-2xl font-bold">3 из 3 · Отчёт до отправки</h1>
 <p>{jobLabel(id,job.createdAt)} · {job.companyName} · {job.tier} · {job.clientEmail}</p>
 <p className="bg-amber-50 rounded-xl p-4">Клиент ещё не получил отчёт. Проверьте ответы, сохраните правки и откройте предпросмотр.</p>
 {gate&&<aside className="rounded border p-4"><strong>Полнота проверки · {gate.score}/100</strong>{[...gate.critical,...gate.issues].map(x=><p key={x}>{x}</p>)}{gate.critical.length>0&&<b>Отправка заблокирована</b>}</aside>}
 {invalid&&<p role="alert">Отправка остановлена. Проверьте адреса конкурентов, сохраните правки и подтвердите актуальную версию. Допускаются до трёх разных сайтов HTTPS.</p>}
 {saved&&<p role="status">Черновик сохранён. Проверьте версию {r.revision} перед отправкой.</p>}
 {brief?.limitations.length?<aside className="rounded border border-amber-400 p-4"><strong>Проверить до выдачи</strong>{brief.limitations.map(item=><p key={item}>{item}</p>)}</aside>:null}
 <strong>{a?.summary??"Результат "+job.report?.overallScore+"%"}</strong>
 <details><summary>Ответы моделей · {job.queryResults.length}</summary>{job.queryResults.map(q=><details key={q.id} className="border-b py-3"><summary>{q.platform} · {isBrandQuestion(q.query)?"Прямой вопрос · ":""}{q.query}</summary><p className="whitespace-pre-wrap">{q.response}</p></details>)}</details>
 <form key={r.revision} action={decide.bind(null,id,r.revision)} className="space-y-5">
 <h2 className="text-xl font-semibold">Проверка конкурентов</h2>
 <p>Оставьте адрес пустым, чтобы исключить название. Для подтверждения укажите страницу с сопоставимым предложением в нужном регионе. До трёх разных сайтов. Проверьте, что это продавец или поставщик, а не упомянутый товар.</p>
 {!r.candidates.length&&<p>В ответах нет подходящих кандидатов. Список останется пустым.</p>}
 {r.candidates.map(c=><div key={c.name} className="space-y-2 rounded-xl border p-4"><strong>{c.name} · {c.mentionCount} отв. · {c.platforms.join(", ")}</strong><p>{c.sample}</p><blockquote className="text-sm text-gray-600">…{c.quote}…</blockquote><input className="w-full border rounded p-2" name={"url:"+c.name} aria-label={"Источник "+c.name} type="url" placeholder="https://…  ·  Ссылка на предложение" defaultValue={r.sources[c.name]??""}/></div>)}
 <label className="block font-semibold">Вывод для клиента<textarea required maxLength={480} rows={4} name="summary" defaultValue={r.summary} className="w-full rounded border p-3 font-normal"/></label>
 {a?.actions.map((action,i)=><label key={i} className="block">{i+1}. {action.title} · {action.observation}<textarea name={"action"+i} required rows={4} maxLength={540} className="w-full rounded border p-3" defaultValue={r.actions[i]||(action.task.length>540?"":action.task)}/></label>)}
 <ReleaseControls id={id} revision={r.revision}/>
 </form></main>
}
