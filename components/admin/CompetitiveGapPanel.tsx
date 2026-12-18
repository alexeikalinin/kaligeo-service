"use client"

import { useEffect, useState } from "react"
import type { GapOperation, readCompetitiveGapOperator } from "@/lib/competitive-gaps/service"

type View=ReturnType<typeof readCompetitiveGapOperator>
const field=(form:FormData,name:string)=>String(form.get(name)??"")
const input="block w-full rounded border p-2 my-2"

/** A deliberately narrow review: one selected page per participant, never a whole-site absence claim. */
export function gapOperationFromForm(form:FormData,view:View):GapOperation{
 const target=view.targets.find(p=>p.id===field(form,"target")),competitor=view.competitors.find(p=>p.id===field(form,"competitor"))
 const own=view.captures.find(c=>c.id===field(form,"own")),rival=view.captures.find(c=>c.id===field(form,"rival"))
 const topic=field(form,"topic").trim(),quote=field(form,"quote"),occurrence=Number(field(form,"occurrence"))
 const rationale=field(form,"rationale").trim(),coverageRationale=field(form,"coverageRationale").trim(),result=field(form,"result")
 if(!target||!competitor||!own||!rival||own.id===rival.id||!topic||topic.length>500)throw Error("Выберите тему, участников и разные источники.")
 if(!quote||quote.length>4000||!Number.isInteger(occurrence)||occurrence<1)throw Error("Нужны точная цитата и номер её вхождения от 1.")
 let start=-1
 for(let i=0;i<occurrence;i++){start=rival.text.indexOf(quote,start+1);if(start<0)throw Error("Цитата не найдена в выбранном снимке конкурента.")}
 if(rationale.length<20||coverageRationale.length<20||form.get("humanAttestation")!=="on"||form.get("participantAttestation")!=="on")throw Error("Нужны два обоснования от 20 символов и оба ручных подтверждения.")
 if(!["observed","not-observed-in-selected-captures","unresolved"].includes(result))throw Error("Выберите результат проверки страницы клиента.")
 const ref=(source:typeof own)=>({sourceId:source.id,textHash:source.textHash,rawHash:source.rawHash,capturedAt:source.capturedAt})
 return{operation:"record-review",revision:view.audit.revision,participantAttestation:true,scope:{version:"competitive-gap-scope-v1",topic,target:{...target,origin:new URL(own.url).origin+"/",sourceIds:[own.id],actionSourceId:own.id},competitor:{...competitor,origin:new URL(rival.url).origin+"/",sourceIds:[rival.id]}},review:{version:"competitive-gap-review-v1",humanAttestation:true,rationale,competitorSupport:[{...ref(rival),quote,start,end:start+quote.length}],targetReview:{result:result as GapOperation["review"]["targetReview"]["result"],captures:[ref(own)],coverageRationale}}}
}

export async function gapEditorRequest(jobId:string,operation?:GapOperation,signal?:AbortSignal):Promise<View>{
 const response=await fetch(`/api/report/${encodeURIComponent(jobId)}/competitive-gaps`,{method:operation?"POST":"GET",credentials:"same-origin",cache:"no-store",signal,...(operation?{headers:{"Content-Type":"application/json"},body:JSON.stringify(operation)}:{})})
 const body=await response.json()
 if(!response.ok)throw Error(response.status===409?"Конфликт версии или источников. Обновите реестр и перепроверьте форму.":response.status===503?"Проверка конкурентных пробелов выключена.":response.status===403?"Нет доступа оператора.":"Не удалось выполнить операцию.")
 if(body?.audit?.version!=="competitive-gap-registry-v1"||!Number.isInteger(body.audit.revision)||body.audit.revision<0||![body.targets,body.competitors,body.captures,body.audit.entries,body.public?.entries].every(Array.isArray))throw Error("Неизвестный контракт реестра. Запись заблокирована.")
 return body
}

export function CompetitiveGapPanel({jobId}:{jobId:string}){return <Editor key={jobId} jobId={jobId}/>}
function Editor({jobId}:{jobId:string}){
 const [view,setView]=useState<View|null>(null),[busy,setBusy]=useState(true),[blocked,setBlocked]=useState(false),[error,setError]=useState(""),[success,setSuccess]=useState(""),[formEpoch,setFormEpoch]=useState(0)
 useEffect(()=>{const controller=new AbortController();gapEditorRequest(jobId,undefined,controller.signal).then(result=>{if(!controller.signal.aborted)setView(result)}).catch(cause=>{if(!controller.signal.aborted)setError(String(cause.message))}).finally(()=>{if(!controller.signal.aborted)setBusy(false)});return()=>controller.abort()},[jobId])
 async function reload(){setBusy(true);setError("");setSuccess("");try{setView(await gapEditorRequest(jobId));setBlocked(false);setFormEpoch(value=>value+1)}catch(cause){setView(null);setError(cause instanceof Error?cause.message:"Не удалось загрузить.")}finally{setBusy(false)}}
 async function submit(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();if(!view||busy||blocked)return
  const form=event.currentTarget
  let operation:GapOperation
  try{operation=gapOperationFromForm(new FormData(form),view)}catch(cause){setError(cause instanceof Error?cause.message:"Проверьте поля.");return}
  setBusy(true);setError("");setSuccess("")
  try{setView(await gapEditorRequest(jobId,operation));setSuccess("Оценка сохранена в истории.");form.reset()}catch(cause){setError(cause instanceof Error?cause.message:"Ошибка записи.");setBlocked(true)}finally{setBusy(false)}
 }
 function participants(name:string,title:string,items:{id:string;name:string}[]){return <label>{title}<select name={name} required className={input}><option value="">Выберите участника</option>{items.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
 function sources(name:string,title:string){return <label>{title}<select name={name} required className={input}><option value="">Выберите снимок</option>{view?.captures.map(c=><option key={c.id} value={c.id}>{c.url} · {c.capturedAt}</option>)}</select></label>}
 return <section className="space-y-4 rounded border p-5" aria-label="Конкурентные темы">
  <h2 className="text-xl font-semibold">Ручная проверка конкурентных тем</h2>
  <p>Проверяется одна выбранная страница каждого участника. Отсутствие темы на ней не доказывает отсутствие на всём сайте или причину видимости в нейросетях. Источники сначала сохраните в фактическом аудите.</p>
  <button type="button" onClick={reload} disabled={busy} className={input}>Обновить конкурентный реестр</button>
  {busy?<p role="status">Загрузка или сохранение…</p>:null}{error?<p role="alert">{error}</p>:null}{success?<p role="status">{success}</p>:null}
  {blocked?<p>Запись заблокирована до обновления. Автоматического повтора нет; при обновлении форма очищается, чтобы заново выбрать и проверить доказательства.</p>:null}
  {view?<><p>Версия {view.audit.revision}; сохранено оценок: {view.audit.entries.length}.</p>
   {view.captures.map(c=><details key={c.id}><summary>{c.url} · {c.capturedAt}</summary><p>После переходов: {c.finalUrl}</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap">{c.text}</pre></details>)}
   <form key={formEpoch} onSubmit={submit}><fieldset disabled={busy||blocked||!view.captures.length||!view.targets.length||!view.competitors.length} className="space-y-3">
    <label>Тема<input name="topic" required maxLength={500} className={input}/></label>
    {participants("target","Сущность клиента",view.targets)}{participants("competitor","Конкурент",view.competitors)}
    {sources("own","Страница клиента для проверки и возможного изменения")}{sources("rival","Страница конкурента")}
    <label>Точная цитата поддержки темы у конкурента<textarea name="quote" required maxLength={4000} className={input}/></label>
    <label>Номер вхождения цитаты<input name="occurrence" type="number" required min={1} step={1} defaultValue={1} className={input}/></label>
    <label>Результат проверки страницы клиента<select name="result" required defaultValue="" className={input}><option value="" disabled>Выберите решение</option><option value="observed">Тема обнаружена</option><option value="not-observed-in-selected-captures">Тема не обнаружена в выбранном снимке</option><option value="unresolved">Недостаточно доказательств</option></select></label>
    <label>Как проверена вся выбранная страница клиента<textarea name="coverageRationale" required minLength={20} maxLength={4000} className={input}/></label>
    <label>Обоснование смысловой поддержки темы цитатой<textarea name="rationale" required minLength={20} maxLength={4000} className={input}/></label>
    <label className="block"><input name="participantAttestation" type="checkbox" required/> Я проверил принадлежность страниц выбранным участникам.</label>
    <label className="block"><input name="humanAttestation" type="checkbox" required/> Я лично прочитал снимки и проверил смысл темы.</label>
    <button type="submit" className={input}>Сохранить ручную оценку</button>
   </fieldset></form>
   {!view.captures.length||!view.targets.length||!view.competitors.length?<p>Для записи нужны сохранённые источники, утверждённая сущность клиента и конкурент в настройках аудита.</p>:null}
   {view.public.entries.map(entry=><article key={entry.id} className="rounded border p-3"><p>{entry.topic??"Область изменилась"} · {entry.state}</p>{entry.notes.map(note=><p key={note}>{note}</p>)}{entry.action?<p>{entry.action.url}: {entry.action.change} Эффект — гипотеза.</p>:null}</article>)}
  </>:null}
 </section>
}
