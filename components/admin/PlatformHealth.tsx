"use client"
import {useRouter} from "next/navigation"
import { PLATFORM_NAMES } from "@/lib/report/platform-labels"

import {useEffect,useRef,useState} from "react"
import type {PlatformProbe} from "@/lib/ai-clients/preflight"
const names = PLATFORM_NAMES
export function PlatformHealth({active}:{active:string[]}){
 const router=useRouter()
 const [selected,setSelected]=useState(active),[results,setResults]=useState<PlatformProbe[]>([]),[runId,setRunId]=useState<string|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState("")
 const pending=useRef(false)
 async function start(){if(pending.current)return;pending.current=true;setLoading(true);setError("");try{const r=await fetch("/api/admin/platform-health",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({platforms:selected})});const data=await r.json();if(!r.ok)throw Error(data.error);setRunId(data.runId)}catch(e){setError(String(e));setLoading(false);pending.current=false}}
 useEffect(()=>{
  if(!runId)return
  let stopped=false,inFlight=false;const deadline=Date.now()+180000
  const poll=async()=>{if(stopped||inFlight)return;inFlight=true;try{if(Date.now()>deadline)throw Error("Проверка ещё выполняется. Обновите страницу позже.");const r=await fetch(`/api/admin/platform-health?runId=${runId}`);const data=await r.json();if(!r.ok)throw Error(data.error);if(stopped)return;if(data.status==="COMPLETED"){setResults(data.output.results);router.refresh();setLoading(false);pending.current=false;stopped=true}else if(["FAILED","CRASHED","CANCELED","SYSTEM_FAILURE","EXPIRED","TIMED_OUT"].includes(data.status))throw Error(data.error??"Проверка не завершена")}catch(e){if(!stopped){setError(String(e));setLoading(false);pending.current=false;stopped=true}}finally{inFlight=false}}
  void poll();const timer=setInterval(()=>void poll(),2000);return()=>{stopped=true;clearInterval(timer)}
 },[runId])
 return <section className="bg-white border border-[#E5E5E1] rounded-xl p-6 space-y-4"><h2 className="font-semibold">Реальная проверка AI-платформ</h2><p className="text-sm text-[#6A6D75]">Каждой выбранной модели отправляется один короткий вопрос. Проверка расходует небольшое количество токенов. Запросы выполняются из того же фонового процесса, что и аудит.</p><div className="flex flex-wrap gap-3">{Object.entries(names).filter(([key])=>active.includes(key)).map(([key,name])=><label key={key}><input disabled={loading} type="checkbox" checked={selected.includes(key)} onChange={e=>setSelected(e.target.checked?[...selected,key]:selected.filter(p=>p!==key))}/> {name}</label>)}</div><button disabled={loading||!selected.length} onClick={()=>void start()} className="border px-4 py-2 disabled:opacity-50">{loading?"Проверяем…":"Задать проверочный вопрос"}</button>{error?<p role="alert" className="text-red-700">{error}</p>:null}{results.map(r=><article key={r.platform} className="border p-3"><p>{r.name} · {r.model} · {r.status==="ok"?"Ответ получен":r.status==="unconfigured"?"Не настроено":"Ошибка"}</p><p>{r.message}</p>{r.response?<p>Ответ: {r.response}</p>:null}<p className="text-xs text-[#6A6D75]">{new Date(r.checkedAt).toLocaleString("ru-RU",{timeZone:"Europe/Minsk"})} · {r.durationMs} мс</p><a href={r.dashboardUrl} target="_blank" rel="noreferrer" className="underline">Баланс и лимиты провайдера</a></article>)}<p className="text-xs text-[#6A6D75]">Успешный ответ подтверждает доступ сейчас, но не гарантирует средств на весь аудит. Автоматическая проверка перед аудитом использует успешный результат не старше 5 минут.</p></section>
}
