"use client"
import { PLATFORM_NAMES } from "@/lib/report/platform-labels"
import { useState } from "react"
import type { ImplementationJournal } from "@/lib/implementation/journal"
interface Finding {url:string;id:string;evidence:string;action:string}
export function ImplementationPanel({jobId,initial,findings,platforms}:{jobId:string;initial:ImplementationJournal;findings:Finding[];platforms:string[]}){
 const [journal,setJournal]=useState(initial),[error,setError]=useState(""),[pending,setPending]=useState(false)
 async function send(body:Record<string,unknown>){
  setPending(true);setError("")
  try{
   const response=await fetch(`/api/report/${jobId}/implementation`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...body,revision:journal.revision})})
   const data=await response.json()
   if(!response.ok){
    if(response.status===409){const latest=await fetch(`/api/report/${jobId}/implementation`);if(latest.ok)setJournal(await latest.json())}
    throw new Error(data.error??"Изменения не сохранены")
   }
   setJournal(data)
  }catch(e){setError(e instanceof Error?e.message:"Ошибка сети")}finally{setPending(false)}
 }
 const inputClass="rounded border border-[var(--rule)] bg-[var(--bone)] p-2 text-sm"
 const statuses={planned:"Запланировано",in_progress:"В работе",implemented:"Внедрено"}
 return <section className="mx-auto max-w-6xl space-y-4 p-6"><h2 className="text-xl font-semibold">Исправления и проверка результата</h2>
 <p className="text-sm">Выполненная задача ещё не доказывает рост видимости. Свяжите её с повторной технической проверкой или сопоставимым аудитом.</p>
 {error&&<p role="alert" className="text-red-700">{error}</p>}
 <form className="grid gap-3 rounded border border-[var(--rule)] p-4" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const source=findings[Number(f.get("finding"))];if(!source)return;void send({operation:"create",url:source.url,findingId:source.id,owner:String(f.get("owner")),dueAt:f.get("due")?new Date(String(f.get("due"))+"T12:00:00+03:00").toISOString():null,expectedMetric:String(f.get("metric")),platform:String(f.get("platform")),effort:String(f.get("effort"))})}}>
 <label>Подтверждённая проблема<select name="finding" className={inputClass} required disabled={!findings.length}>{findings.map((f,i)=><option key={`${f.url}-${f.id}`} value={i}>{f.url} · {f.evidence.slice(0,100)}</option>)}</select></label>
 {!findings.length&&<p>Нет подтверждённых технических проблем для создания задач.</p>}
 <label>Ответственный <input className={inputClass} name="owner" maxLength={120} required/></label>
 <label>Срок <input className={inputClass} name="due" type="date"/></label>
 <label>Проверяемый результат <select className={inputClass} name="metric"><option value="technicalRecheck">Повторная техническая проверка</option><option value="mentionRate">Доля упоминаний</option><option value="ownedCitationRate">Цитирование своего сайта</option></select></label>
 <label>Модель <select className={inputClass} name="platform">{platforms.map(p=><option key={p} value={p}>{PLATFORM_NAMES[p]??p}</option>)}</select></label>
 <label>Трудоёмкость <select className={inputClass} name="effort"><option value="low">Низкая</option><option value="medium">Средняя</option><option value="high">Высокая</option></select></label>
 <button className={inputClass} disabled={pending||!findings.length}>Создать задачу</button></form>
 {journal.tasks.map(task=><article key={task.id} className="space-y-3 rounded border border-[var(--rule)] p-4"><h3 className="font-semibold">{task.title}</h3><p className="break-words text-sm">{task.url}</p><blockquote className="text-sm">{task.evidence.quote} · {task.evidence.checkedAt}</blockquote><p>{task.action}</p><p className="text-sm">Проверяем: {({mentionRate:"долю упоминаний",ownedCitationRate:"цитирование своего сайта",technicalRecheck:"устранение технической проблемы"})[task.expectedMetric]}{task.expectedMetric!=="technicalRecheck"?` · ${PLATFORM_NAMES[task.platform]??task.platform}`:""}</p><p className="text-sm">{task.owner||"Ответственный не назначен"} · {statuses[task.status]}{task.dueAt?` · срок ${new Date(task.dueAt).toLocaleDateString("ru-RU",{timeZone:"Europe/Minsk"})}`:""}</p>
 <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void send({operation:"update",taskId:task.id,status:String(f.get("status")),note:String(f.get("note"))})}}><label>Статус <select name="status" className={inputClass} defaultValue={task.status}><option value="planned">Запланировано</option><option value="in_progress">В работе</option><option value="implemented">Внедрено</option></select></label><input name="note" className={inputClass} aria-label="Описание изменения" placeholder="Что изменено" maxLength={2000} required/><button className={inputClass} disabled={pending}>Сохранить изменение</button></form>
 {task.status==="implemented"&&!task.source&&<form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void send({operation:"verify",taskId:task.id,followUpId:String(new FormData(e.currentTarget).get("follow"))})}}><input className={inputClass} name="follow" aria-label="ID повторного аудита" placeholder="ID повторного аудита" required/><button className={inputClass} disabled={pending}>Проверить результат</button></form>}
 {task.verification&&<p className="text-sm">Было: {task.verification.before??"N/A"}; стало: {task.verification.after??"N/A"}{task.verification.delta===null?"":`; изменение ${task.verification.delta.toFixed(1)} п.п.`}. {task.verification.conclusion}</p>}
 <details><summary>История задачи</summary>{journal.events.filter(e=>e.taskId===task.id).map(e=><p className="mt-2 break-words text-sm" key={e.id}>{e.at} · {({created:"Создание",planned:"Запланировано",in_progress:"В работе",implemented:"Внедрено",verified:"Проверка результата"} as Record<string,string>)[e.kind]??"Изменение"} · {e.kind==="verified"?"Повторная проверка привязана к задаче.":e.note}</p>)}</details></article>)}
 </section>
}
