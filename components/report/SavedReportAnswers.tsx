import type { SavedReportAnswer } from "@/lib/report/report-state"
import { PLATFORM_NAMES } from "@/lib/report/platform-labels"

export function SavedReportAnswers({answers}:{answers:SavedReportAnswer[]}){
  return <section className="mx-auto max-w-6xl space-y-4 p-6" aria-label="Сохранённые ответы">
    <h2 className="text-xl font-semibold">Сохранённые ответы ({answers.length})</h2>
    <p className="text-sm">Это исходные тексты, включая несопоставленные и пустые записи. Они не подтверждают полноту панели, рекомендации, тональность или поддержку утверждений источниками.</p>
    {answers.length===0?<p>Исходные ответы не сохранены.</p>:answers.map((answer,index)=><details key={`${answer.id}-${index}`} className="rounded-lg border border-[var(--rule)] p-4">
      <summary>{PLATFORM_NAMES[answer.platform]??answer.platform} · {answer.query}</summary>
      <p className="my-3 text-xs">ID: {answer.id} · {answer.panel==="unassigned"?"Не сопоставлен однозначно с текущей панелью":answer.panel==="recognition"?"Recognition — прямой вопрос о бренде":"Discovery — вопрос выбора"}</p>
      <pre className="whitespace-pre-wrap break-words font-sans text-sm">{answer.response.trim()?answer.response:"Пустой сохранённый ответ — не считается полученным ответом."}</pre>
    </details>)}
  </section>
}
