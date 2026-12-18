"use client"

import { useEffect, useRef, useState } from "react"
import type { FactualAudit, FactOperation } from "@/lib/facts/journal"

export interface FactualAuditPanelProps {
  jobId: string
  entities: {id:string;name:string}[]
  answers: {id:string;platform:string;query:string;response:string;kind?:"observation"|"query-result"}[]
}
export interface FactualEditorView {
  audit:FactualAudit|null
  readStatus:"absent"|"invalid-contract"|"stale-scope"|"unverified-answers"|"stale-answers"|"verified"
  notes:string[]
}
const inputClass="mt-1 block w-full rounded border border-[#DDDED8] bg-white p-2 text-sm"
const buttonClass="rounded border border-[#BEC8AE] bg-[#EFF5E7] px-4 py-2 text-sm disabled:opacity-50"
const readOnlyStatuses=new Set(["invalid-contract","stale-scope","unverified-answers","stale-answers"])
const statusLabels:Record<FactualEditorView["readStatus"],string>={absent:"Реестр ещё не создан",verified:"Сохранённые доказательства проверены",'invalid-contract':"Сохранённый контракт не прошёл проверку",'stale-scope':"Утверждённая бизнес-карта изменилась",'unverified-answers':"Исходные ответы не проверены",'stale-answers':"Исходные ответы изменились или отсутствуют"}

/** Offsets use JavaScript UTF-16, exactly as the existing API's String.slice contract. */
export function exactClaimSpan(response:string,quote:string,occurrence=1){
  if(!quote||!Number.isInteger(occurrence)||occurrence<1)throw Error("Укажите точную непустую цитату и номер вхождения от 1.")
  let start=-1
  for(let index=0;index<occurrence;index++){
    start=response.indexOf(quote,start+1)
    if(start<0)throw Error("Такое вхождение цитаты не найдено в выбранном сохранённом ответе.")
  }
  return {start,end:start+quote.length}
}
function field(form:FormData,name:string){const value=form.get(name);return typeof value==="string"?value:""}
function positiveInt(value:string){const number=Number(value);if(!Number.isInteger(number)||number<1)throw Error("Нужен целый номер версии от 1.");return number}
function factReference(value:string){const parsed:unknown=JSON.parse(value);if(!Array.isArray(parsed)||parsed.length!==2||typeof parsed[0]!=="string")throw Error("Выберите версию факта.");return{factId:parsed[0],factVersion:positiveInt(String(parsed[1]))}}
function iso(value:string){const date=new Date(value);if(!value||!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!Number.isFinite(date.getTime()))throw Error("Укажите дату действия факта с часовым поясом.");return date.toISOString()}
function humanReview(form:FormData){
  const reviewerName=field(form,"reviewerName").trim(),rationale=field(form,"rationale").trim()
  if(reviewerName.length<2||rationale.length<10||form.get("humanAttestation")!=="on")throw Error("Нужны имя проверяющего, обоснование от 10 символов и явное ручное подтверждение.")
  return{reviewerName,rationale,humanAttestation:true as const}
}
/** Payload construction is browser-safe; all authority and provenance checks remain on the server. */
export function factualOperationFromForm(form:FormData,revision:number,answers:FactualAuditPanelProps["answers"]):FactOperation {
  const operation=field(form,"operation")
  if(!Number.isInteger(revision)||revision<0)throw Error("Сначала загрузите актуальную версию реестра.")
  switch(operation){
    case "capture-source":return{operation,revision,url:field(form,"url").trim()}
    case "draft-fact":return{operation,revision,factId:field(form,"factId").trim(),entityId:field(form,"entityId"),predicate:field(form,"predicate").trim(),value:field(form,"value").trim(),sourceId:field(form,"sourceId"),sourceQuote:field(form,"sourceQuote"),validFrom:iso(field(form,"validFrom")),validUntil:field(form,"validUntil")?iso(field(form,"validUntil")):null}
    case "approve-fact":return{operation,revision,...factReference(field(form,"fact")),...humanReview(form)}
    case "register-claim":{
      const reference=field(form,"answer"),answer=answers.find(a=>JSON.stringify([a.kind??"query-result",a.id])===reference)
      if(!answer)throw Error("Выберите сохранённый ответ этого аудита.")
      const quote=field(form,"quote"),span=exactClaimSpan(answer.response,quote,positiveInt(field(form,"occurrence")))
      return{operation,revision,...factReference(field(form,"fact")),answerId:answer.id,answerKind:answer.kind??"query-result",quote,...span}
    }
    case "review-claim":{
      const verdict=field(form,"verdict")
      if(!["correct","contradicted","unresolved"].includes(verdict))throw Error("Выберите результат проверки утверждения.")
      return{operation,revision,claimId:field(form,"claimId"),verdict:verdict as "correct"|"contradicted"|"unresolved",...humanReview(form)}
    }
    case "review-source-support":{
      const verdict=field(form,"verdict")
      if(!["supported","contradicted","unresolved"].includes(verdict))throw Error("Выберите результат проверки поддержки источником.")
      return{operation,revision,claimId:field(form,"claimId"),sourceId:field(form,"sourceId"),sourceQuote:field(form,"sourceQuote"),verdict:verdict as "supported"|"contradicted"|"unresolved",...humanReview(form)}
    }
    default:throw Error("Неизвестная операция.")
  }
}
export class FactualUiRequestError extends Error {constructor(message:string,public readonly status:number){super(message)}}
export async function factualEditorRequest(jobId:string,operation?:FactOperation,signal?:AbortSignal):Promise<FactualEditorView>{
  const response=await fetch(`/api/report/${encodeURIComponent(jobId)}/facts`,{
    method:operation?"POST":"GET",credentials:"same-origin",cache:"no-store",signal,
    ...(operation?{headers:{"Content-Type":"application/json"},body:JSON.stringify(operation)}:{}),
  })
  const body:unknown=await response.json().catch(()=>null)
  if(!response.ok){
    const detail=body&&typeof body==="object"&&"error" in body&&typeof body.error==="string"?body.error:"Ответ сервера не содержит пояснения."
    const message=response.status===409?"Конфликт версии или доказательств. Загрузите реестр заново и повторно проверьте операцию. "+detail:response.status===503?"Фактический аудит недоступен: функция выключена. Настройки не изменены.":response.status===403?"Нет доступа оператора. Проверьте вход в админку.":detail
    throw new FactualUiRequestError(message,response.status)
  }
  if(!body||typeof body!=="object"||!("audit" in body)||!("readStatus" in body)||typeof body.readStatus!=="string"||!Object.prototype.hasOwnProperty.call(statusLabels,body.readStatus)||!("notes" in body)||!Array.isArray(body.notes)||body.notes.some(note=>typeof note!=="string"))throw Error("Сервер вернул неизвестный формат реестра. Запись заблокирована.")
  const audit=body.audit
  if(audit!==null&&(!audit||typeof audit!=="object"||!("version" in audit)||audit.version!=="factual-audit-v1"||!("revision" in audit)||!Number.isInteger(audit.revision)||Number(audit.revision)<0||["sources","facts","factApprovals","claims","reviews","sourceReviews","events"].some(key=>!Array.isArray((audit as Record<string,unknown>)[key]))))throw Error("Сервер вернул неизвестный контракт реестра. Запись заблокирована.")
  return body as FactualEditorView
}

function ReviewFields(){return <>
  <label>Проверяющий<input name="reviewerName" required minLength={2} maxLength={150} className={inputClass}/></label>
  <label>Обоснование решения<textarea name="rationale" required minLength={10} maxLength={2000} className={inputClass}/></label>
  <label className="flex items-start gap-2"><input type="checkbox" name="humanAttestation" required/>Я лично проверил выбранные доказательства и подтверждаю это решение.</label>
</>}
function FactOptions({facts}:{facts:FactualAudit["facts"]}){return <><option value="">Выберите версию факта</option>{facts.map(f=><option key={`${f.id}:${f.version}`} value={JSON.stringify([f.id,f.version])}>{f.id} · v{f.version} · {f.predicate}: {f.value}</option>)}</>}

export function FactualAuditPanel(props:FactualAuditPanelProps){
  return <FactualAuditEditor key={props.jobId} {...props}/>
}

function FactualAuditEditor({jobId,entities,answers}:FactualAuditPanelProps){
  const [view,setView]=useState<FactualEditorView|null>(null)
  const [busy,setBusy]=useState(true),[error,setError]=useState(""),[conflict,setConflict]=useState(false),[success,setSuccess]=useState("")
  const generation=useRef(0)
  async function load(){
    const current=++generation.current
    setBusy(true);setError("");setSuccess("")
    try{const result=await factualEditorRequest(jobId);if(current===generation.current){setView(result);setConflict(false)}}
    catch(cause){if(current===generation.current){setView(null);setError(cause instanceof Error?cause.message:"Не удалось загрузить реестр.")}}
    finally{if(current===generation.current)setBusy(false)}
  }
  useEffect(()=>{
    const current=++generation.current,controller=new AbortController()
    let active=true
    factualEditorRequest(jobId,undefined,controller.signal).then(result=>{if(active&&current===generation.current)setView(result)}).catch(cause=>{if(active&&current===generation.current&&!controller.signal.aborted)setError(cause instanceof Error?cause.message:"Не удалось загрузить реестр.")}).finally(()=>{if(active&&current===generation.current)setBusy(false)})
    return()=>{active=false;controller.abort()}
  },[jobId])
  const blocked=busy||!view||conflict||readOnlyStatuses.has(view.readStatus)
  const audit=view?.audit,revision=audit?.revision??0
  const facts=audit?.facts??[],sources=audit?.sources??[],claims=audit?.claims??[]
  const approved=facts.filter(f=>audit?.factApprovals.some(a=>a.factId===f.id&&a.factVersion===f.version))
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(blocked)return
    const form=event.currentTarget,current=generation.current
    let operation:FactOperation
    try{operation=factualOperationFromForm(new FormData(form),revision,answers)}catch(cause){setError(cause instanceof Error?cause.message:"Проверьте поля.");return}
    setBusy(true);setError("");setSuccess("")
    try{const result=await factualEditorRequest(jobId,operation);if(current===generation.current){setView(result);setSuccess("Операция сохранена. Проверьте новую версию реестра.");form.reset()}}
    catch(cause){if(current===generation.current){setError(cause instanceof Error?cause.message:"Не удалось сохранить. Перед повтором загрузите реестр.");setConflict(true)}}
    finally{if(current===generation.current)setBusy(false)}
  }
  function operationForm(operation:string,title:string,content:React.ReactNode,disabled=false){return <details className="rounded border border-[#DDDED8] p-4"><summary className="font-semibold">{title}</summary><form onSubmit={submit} className="mt-4"><input type="hidden" name="operation" value={operation}/><fieldset disabled={blocked||disabled} className="space-y-4 disabled:opacity-60">{content}<button className={buttonClass} type="submit">Сохранить операцию</button></fieldset></form></details>}
  return <section className="space-y-4 rounded-xl border border-[#DDDED8] bg-white p-6" aria-label="Ручная проверка фактов">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Ручная проверка фактов</h2><button type="button" onClick={()=>void load()} disabled={busy} className={buttonClass}>Загрузить актуальный реестр</button></div>
    <p className="text-sm text-[#6A6D75]">Проверяются только явно зарегистрированные утверждения. Это не автоматическая проверка всех фактов ответа. Добавление источника или черновика не утверждает факт; ссылка в ответе не доказывает смысловую поддержку.</p>
    {busy?<p role="status">Загрузка или сохранение…</p>:null}
    {error?<p role="alert" className="text-red-700">{error}</p>:null}
    {success?<p role="status" className="text-green-800">{success}</p>:null}
    {conflict?<p>Данные формы сохранены в полях, но новая запись заблокирована. Обновите реестр и проверьте доказательства заново; автоматического повтора нет.</p>:null}
    {view?<><p>{statusLabels[view.readStatus]} · версия реестра {revision}</p>{view.notes.map(note=><p key={note} className="text-sm">{note}</p>)}<p className="text-sm">Сохранено источников: {sources.length}; версий фактов: {facts.length}; утверждено версий: {approved.length}; утверждений: {claims.length}.</p></>:null}
    {view&&readOnlyStatuses.has(view.readStatus)?<p className="text-amber-800">Реестр доступен для чтения. Прежние оценки нельзя использовать как текущие. Для продолжения нужны актуальная утверждённая бизнес-карта и неизменные исходные ответы.</p>:null}
    {operationForm("capture-source","1. Сохранить источник",<label>Публичный URL источника<input name="url" type="url" required maxLength={2000} className={inputClass}/><span className="text-xs">Сервер проверяет публичный доступ и сохраняет текст с датой и hash. Страница не становится подтверждённым фактом автоматически.</span></label>)}
    {sources.map(source=><details key={source.id} className="rounded border p-3"><summary>Источник {source.id} · {source.capturedAt}</summary><p className="my-2 break-all">{source.url}</p><p className="my-2 break-all">После переходов: {source.finalUrl}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-sans text-sm">{source.text}</pre></details>)}
    {operationForm("draft-fact","2. Создать версию факта",<>
      <label>ID факта<input name="factId" required maxLength={150} className={inputClass}/><span className="text-xs">Для следующей версии используйте тот же ID, сущность и предикат.</span></label>
      <label>Утверждённая сущность<select name="entityId" required className={inputClass}><option value="">Выберите сущность</option>{entities.map(entity=><option key={entity.id} value={entity.id}>{entity.name}</option>)}</select></label>
      <label>Предикат<input name="predicate" required maxLength={150} className={inputClass}/></label><label>Проверяемое значение<textarea name="value" required maxLength={2000} className={inputClass}/></label>
      <label>Сохранённый источник<select name="sourceId" required className={inputClass}><option value="">Выберите источник</option>{sources.map(source=><option key={source.id} value={source.id}>{source.url} · {source.capturedAt}</option>)}</select></label>
      <label>Точная цитата из сохранённого текста<textarea name="sourceQuote" required maxLength={4000} className={inputClass}/></label>
      <label>Действует с (ISO-дата с часовым поясом)<input name="validFrom" required placeholder="2026-11-26T00:00:00+03:00" className={inputClass}/></label>
      <label>Действует до (необязательно, ISO-дата)<input name="validUntil" placeholder="2026-12-01T00:00:00+03:00" className={inputClass}/></label>
    </>,!sources.length||!entities.length)}
    {facts.length?<div className="space-y-2">{facts.map(fact=><article key={`${fact.id}:${fact.version}`} className="rounded border p-3 text-sm"><p>{fact.id} · версия {fact.version} · {approved.some(a=>a.id===fact.id&&a.version===fact.version)?"Утверждена вручную":"Черновик, не участвует в проверке"}</p><p>{fact.entityId} · {fact.predicate}: {fact.value}</p><p>Источник: {fact.sourceId}; период {fact.validFrom} — {fact.validUntil??"без указанного окончания"}</p><blockquote className="my-2 border-l pl-3">{fact.sourceQuote}</blockquote></article>)}</div>:null}
    {operationForm("approve-fact","3. Утвердить конкретную версию факта",<><label>Версия факта<select name="fact" required className={inputClass}><FactOptions facts={facts.filter(f=>!approved.includes(f))}/></select></label><ReviewFields/></>,facts.length===approved.length)}
    {operationForm("register-claim","4. Привязать утверждение из сохранённого ответа",<>
      <label>Утверждённая версия факта<select name="fact" required className={inputClass}><FactOptions facts={approved}/></select></label>
      <label>Сохранённый ответ<select name="answer" required className={inputClass}><option value="">Выберите ответ</option>{answers.map(answer=><option key={`${answer.kind??"query-result"}:${answer.id}`} value={JSON.stringify([answer.kind??"query-result",answer.id])}>{answer.platform} · {answer.query} · {answer.id}</option>)}</select></label>
      <label>Точная цитата утверждения<textarea name="quote" required maxLength={6000} className={inputClass}/></label><label>Номер вхождения этой цитаты<input name="occurrence" type="number" defaultValue={1} min={1} step={1} required className={inputClass}/></label>
      <p className="text-xs">Цитата должна буквально совпасть с текстом ниже. Позиции вычисляются автоматически; сервер повторно проверяет исходный ответ и применимость версии факта на его дату.</p>
    </>,!approved.length||!answers.length)}
    <details className="rounded border p-3"><summary>Исходные ответы для ручного выбора цитаты ({answers.length})</summary>{answers.map(answer=><details key={`${answer.kind??"query-result"}:${answer.id}`} className="my-2 border-t p-2"><summary>{answer.platform} · {answer.query} · {answer.id}</summary><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words font-sans text-sm">{answer.response}</pre></details>)}</details>
    {claims.map(claim=><article key={claim.id} className="rounded border p-3 text-sm"><p>Утверждение {claim.id} · факт {claim.factId} v{claim.factVersion}</p><p>{claim.answer.platform} · {claim.answer.query} · {claim.answer.id}</p><blockquote className="my-2 border-l pl-3">{claim.quote}</blockquote><p>Последняя ручная оценка: {audit?.reviews.filter(review=>review.claimId===claim.id).at(-1)?.verdict??"Не проверено"}</p>{claim.answer.links.map((link,index)=><p key={`${link.url}-${index}`} className="break-all">{link.origin==="provider_citation"?"Нативная ссылка провайдера":"URL в тексте"}: {link.url}</p>)}</article>)}
    {operationForm("review-claim","5. Оценить фактическое утверждение",<><label>Утверждение<select name="claimId" required className={inputClass}><option value="">Выберите утверждение</option>{claims.map(claim=><option key={claim.id} value={claim.id}>{claim.id} · {claim.quote}</option>)}</select></label><label>Результат<select name="verdict" required defaultValue="" className={inputClass}><option value="" disabled>Выберите решение</option><option value="correct">Соответствует утверждённому факту</option><option value="contradicted">Противоречит факту</option><option value="unresolved">Недостаточно доказательств</option></select></label><ReviewFields/></>,!claims.length)}
    {operationForm("review-source-support","6. Отдельно проверить поддержку источником",<>
      <label>Утверждение<select name="claimId" required className={inputClass}><option value="">Выберите утверждение</option>{claims.filter(claim=>claim.answer.links.length).map(claim=><option key={claim.id} value={claim.id}>{claim.id} · {claim.quote}</option>)}</select></label>
      <label>Сохранённый источник<select name="sourceId" required className={inputClass}><option value="">Выберите источник</option>{sources.map(source=><option key={source.id} value={source.id}>{source.url}</option>)}</select></label>
      <label>Точная цитата поддержки/противоречия<textarea name="sourceQuote" required maxLength={4000} className={inputClass}/></label>
      <label>Результат<select name="verdict" required defaultValue="" className={inputClass}><option value="" disabled>Выберите решение</option><option value="supported">Источник поддерживает утверждение</option><option value="contradicted">Источник противоречит утверждению</option><option value="unresolved">Недостаточно доказательств</option></select></label><p className="text-xs">Сервер разрешит review только для URL, действительно связанного с этим ответом; совпадения домена недостаточно.</p><ReviewFields/>
    </>,!sources.length||!claims.some(claim=>claim.answer.links.length))}
    {audit?.sourceReviews.length?<details className="rounded border p-3"><summary>Ручные оценки поддержки источниками ({audit.sourceReviews.length})</summary>{audit.sourceReviews.map((review,index)=><p key={`${review.claimId}-${index}`} className="my-2 text-sm">{review.claimId} · {review.verdict} · {review.linkOrigin} · {review.linkUrl} · {review.at}</p>)}</details>:null}
  </section>
}
