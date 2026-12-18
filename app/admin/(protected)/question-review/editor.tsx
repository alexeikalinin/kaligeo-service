"use client"
import { useRouter } from "next/navigation"
import type { QuestionCard } from "@/lib/questions/question-cards"
import { useRef, useEffect, useState } from "react"

const button = "rounded-lg border border-[#D3D5CC] bg-white px-4 py-2.5 text-sm font-medium hover:bg-[#F2F1EB] disabled:opacity-40"
const field = "w-full rounded-lg border border-[#D3D5CC] bg-white p-3 text-sm text-[#0F1115]"

export default function Editor({tier,proposal,id,queries,version,initialNotes,initialCards=[]}:{tier?:string;proposal?:{hash:string;groups:{label:string;questions:string[]}[]}|null;id:string;queries:string[];version:string;initialNotes:string;initialCards?:QuestionCard[]}) {
 const [budget,setBudget]=useState("")
 const [attested,setAttested]=useState("")
 const monitoring=tier?.startsWith("MONITOR_")
 const [selected,setSelected]=useState<number[]>([])
 const [cards,setCards]=useState(initialCards)
 const [questions,setQuestions]=useState(queries)
 const [savedQuestions,setSavedQuestions]=useState(queries)
 const [notes,setNotes]=useState(initialNotes)
 const [hash,setHash]=useState(version)
 const [message,setMessage]=useState("")
 const router=useRouter()
 const [approved,setApproved]=useState(false)
 const [busy,setBusy]=useState(false)
 const listRef=useRef<HTMLOListElement>(null)
 useEffect(()=>{
  const resize=()=>listRef.current?.querySelectorAll("textarea").forEach(element=>{element.style.height="auto";element.style.height=`${element.scrollHeight}px`})
  window.addEventListener("resize",resize)
  return()=>window.removeEventListener("resize",resize)
 },[])
 const selectAllRef=useRef<HTMLInputElement>(null)
 const allSelected=questions.length>0&&selected.length===questions.length
 useEffect(()=>{if(selectAllRef.current)selectAllRef.current.indeterminate=selected.length>0&&!allSelected},[selected.length,allSelected])
 const dirty=JSON.stringify(questions)!==JSON.stringify(savedQuestions)
 const accepted=questions.filter(q=>cards.some(c=>c.query===q&&c.decision==="accept")).length
 function edit(index:number,value:string){setQuestions(current=>current.map((q,i)=>i===index?value:q))}
 async function submit(action:string){
  if(action!=="approve")setAttested("")
  setBusy(true)
  setMessage("")
  try{
   async function request(nextAction:string,nextHash:string,nextQueries:string[]){
    const response=await fetch(`/api/admin/jobs/${id}/questions`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:nextAction,version:nextHash,queries:nextQueries,notes,indexes:selected,budgetUsd:budget,...(proposal&&attested===proposal.hash?{coverageHash:attested,attestCoverage:true}:{})})})
    const data=await response.json();if(!response.ok)throw Error(data.error);return data
   }
   const data=await request(action,hash,questions)
   if(data.approved){setApproved(true);router.refresh();return}
   setHash(data.hash)
   let nextQueries=questions
   if(action==="save"){setCards([]);setSavedQuestions(questions)}
   if(data.regenerated){nextQueries=data.queries;setQuestions(nextQueries);setSavedQuestions(nextQueries);setCards([]);setSelected([])}
   if(action==="save"||data.regenerated){
    setMessage("Правки сохранены. ИИ проверяет вопросы…")
    const reviewed=await request("review",data.hash,nextQueries)
    setCards(reviewed.cards);router.refresh()
    setMessage("Проверка завершена. Если есть замечания, они показаны под вопросами.")
   }else{
    if(data.cards){setCards(data.cards);router.refresh()}
    setMessage(data.approved?"Вопросы утверждены, аудит поставлен в очередь.":"Проверка завершена.")
   }
  }catch(e){setMessage(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
 }
 if(approved)return <div role="status" className="rounded-xl bg-[#F0F7DA] p-5"><strong>Вопросы утверждены. Опрос поставлен в очередь.</strong><a className="block mt-3 underline" href={`/admin/jobs/${id}`}>Следить за аудитом →</a></div>
 const issue=questions.findIndex(q=>!cards.some(c=>c.query===q&&c.decision==="accept"))
 const tooMany=monitoring&&proposal&&proposal.groups.length>5
 const budgetMissing=monitoring&&(!Number(budget)||Number(budget)<0.01||Number(budget)>1000)
 const action=dirty?"Сохранить и проверить":!cards.length?"Проверить список":issue>=0?"К первому замечанию":tooMany?"Сократить число групп":proposal&&attested!==proposal.hash?"Проверить группы":budgetMissing?"Указать лимит":"Утвердить вопросы и начать аудит"
 function act(){
 if(dirty)return submit("save")
 if(!cards.length)return submit("review")
 if(issue>=0)return listRef.current?.querySelectorAll("textarea")[issue]?.focus()
 if(tooMany||(proposal&&attested!==proposal.hash))return document.getElementById(`coverage-${id}`)?.scrollIntoView({block:"center"})
 if(budgetMissing)return document.getElementById(`budget-${id}`)?.focus()
 return submit("approve")
 }
 return <div className="space-y-5">
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F2F1EB] p-4 text-sm"><div><strong>{questions.length} вопросов</strong><span className="mx-3 text-[#6A6D75]">·</span>Проверку ИИ прошли: {accepted}</div><span className="rounded-full bg-white px-3 py-1 text-[#6A6D75]">Ожидают вашего утверждения</span></div>
  <p className="text-sm text-[#6A6D75]">Редактируйте формулировки в списке. Галочки нужны только для переработки отдельных вопросов. Для утверждения всего списка выбирать вопросы не нужно.</p>


  <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><label className="flex items-center gap-2 font-medium"><input ref={selectAllRef} type="checkbox" aria-label="Выбрать все вопросы" checked={allSelected} onChange={e=>setSelected(e.target.checked?questions.map((_,i)=>i):[])}/>Выбрать все</label><span className="text-[#6A6D75]">Выбрано: {selected.length} из {questions.length}</span></div>
  <ol ref={listRef} aria-label="Список вопросов" className="divide-y divide-[#E5E5E1] overflow-hidden rounded-xl border border-[#E5E5E1] bg-white">
   {questions.map((query,i)=>{
    const card=cards.find(c=>c.query===query)
    return <li key={i} className={`review-question flex-wrap flex min-w-0 items-start gap-2 px-3 py-2 sm:gap-3 ${selected.includes(i)?"bg-[#F6FAED]":"bg-white"}`}>
     <input className="mt-2 shrink-0" type="checkbox" checked={selected.includes(i)} onChange={e=>setSelected(current=>e.target.checked?[...current,i]:current.filter(n=>n!==i))} aria-label={`Выбрать вопрос ${i+1}`}/>
     <span className="w-6 shrink-0 pt-1.5 text-sm tabular-nums text-[#6A6D75]" aria-hidden="true">{String(i+1).padStart(2,"0")}.</span>
     <textarea disabled={busy} aria-label={`Вопрос ${i+1}`} value={query} onChange={e=>edit(i,e.target.value)} ref={element=>{if(element){element.style.height="auto";element.style.height=`${element.scrollHeight}px`}}} rows={1} className="review-question-input min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm leading-6 text-[#0F1115] hover:border-[#E5E5E1] focus:border-[#87A62E] focus:bg-white" />
     {card?.decision!=="accept"&&<span className="shrink-0 pt-2 text-xs text-[#6A6D75]" title={card?"Требует внимания":"Нужна проверка"} aria-label={card?"Требует внимания":"Нужна проверка"}>!</span>}
     {card&&card.decision!=="accept"&&<p className="w-full pl-12 text-xs text-[#854D0E]">Нужно исправить: {card.critique}</p>}
    </li>
   })}
  </ol>
  <div className="space-y-3 rounded-xl border border-[#E5E5E1] bg-[#F2F1EB] p-4"><label className="block text-sm font-semibold" htmlFor={`notes-${id}`}>Замечания к вопросам</label><textarea id={`notes-${id}`} aria-label="Замечания проверяющего" placeholder="Что изменить в выбранных вопросах и почему" rows={3} className={field} value={notes} onChange={e=>setNotes(e.target.value)}/><div className="flex flex-wrap items-center gap-3"><button disabled={busy||dirty||!selected.length||!notes.trim()} onClick={()=>submit("regenerate")} className={button}>Переработать выбранные{selected.length?` · ${selected.length}`:""}</button><span className="text-xs text-[#6A6D75]">После переработки проверка выполнится автоматически. Переработка использует ИИ.</span></div></div>

  {!dirty&&accepted===questions.length&&<section id={`coverage-${id}`} className="space-y-3 rounded-xl border p-4">
  <h3 className="font-semibold">Что войдёт в замер</h3>
  {proposal?<><p>Проверьте группы перед запуском. Прямые вопросы о бренде учитываются отдельно.</p>
  {proposal.groups.map(group=><details key={group.label}><summary className="cursor-pointer">{group.label} · {group.questions.length}</summary><ul className="list-disc pl-5 text-sm">{group.questions.map(q=><li key={q}>{q}</li>)}</ul></details>)}
  <label className="block"><input type="checkbox" checked={attested===proposal.hash} onChange={e=>setAttested(e.target.checked?proposal.hash:"")}/> Проверил соответствие вопросов потребностям, аудиториям и регионам</label>
  {monitoring&&proposal.groups.length>5&&<p role="alert">Больше пяти групп. Короткая проверка не сможет охватить все группы.</p>}</>:<p className="text-sm">Автоматически сгруппировать вопросы не удалось или план уже сохранён. Для сравнения проверьте покрытие отдельно.</p>}
  <label className="block">Лимит расходов на ИИ за аудит, USD<input id={`budget-${id}`} type="number" step="0.01" min="0.01" max="1000" className="ml-2 border rounded p-2 w-28" value={budget} onChange={e=>setBudget(e.target.value)}/></label>
  {monitoring&&<p className="text-sm">Лимит действует на полный аудит и короткий замер вместе и повторяется при продлении. Для подписки лимит обязателен. Если не хватает групп, проверьте, есть ли отдельный вопрос по каждой потребности из карты бизнеса.</p>}
  </section>}
  {!dirty&&proposal&&accepted===questions.length&&attested!==proposal.hash&&<p role="status">Перед запуском проверьте группы в разделе «Что войдёт в замер» и подтвердите покрытие. Если потребность пропущена, измените список вопросов.</p>}
  <div id={`decision-${id}`} className="sticky bottom-3 z-10 rounded-xl border bg-white p-4 shadow-sm flex items-center flex-wrap gap-3">
  <button disabled={busy||!questions.length} onClick={act} className="rounded-lg bg-[#C8F24A] px-5 py-3 text-sm font-semibold disabled:opacity-40">{busy?"Обрабатываем…":action}</button>
  <span role="status" className="text-sm">{message||(!dirty&&issue>=0&&cards.length?`Нужно проверить ${questions.length-accepted} из ${questions.length}`:"")}</span></div>
 </div>
}
