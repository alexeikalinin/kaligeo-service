import { HISTORICAL_REPORT_TITLE, HISTORICAL_REPORT_DESCRIPTION, type SavedReportAnswer } from "@/lib/report/report-state"
import { SavedReportAnswers } from "./SavedReportAnswers"
import { PLATFORM_NAMES } from "@/lib/report/platform-labels"

export function HistoricalReport({companyName,report,answers,pdfPath}:{companyName:string;report:unknown;answers:SavedReportAnswer[];pdfPath?:string}){
  const stored=report&&typeof report==="object"?report as Record<string,unknown>:{}
  const scalar=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)?String(value):"N/A"
  const scores=stored.visibilityScores&&typeof stored.visibilityScores==="object"&&!Array.isArray(stored.visibilityScores)?Object.entries(stored.visibilityScores):[]
  return <>
    <section className="mx-auto max-w-6xl space-y-4 p-6" aria-label="Архивный отчёт">
      <h1 className="text-2xl font-semibold">{companyName}</h1><h2 className="text-xl font-semibold">{HISTORICAL_REPORT_TITLE}</h2>
      <p>{HISTORICAL_REPORT_DESCRIPTION}</p><p>Сохранённый архивный индекс: {scalar(stored.overallScore)} / 100.</p>
      {scores.length?<ul>{scores.map(([platform,value])=><li key={platform}>{PLATFORM_NAMES[platform]??platform}: архивный индекс {scalar(value&&typeof value==="object"?(value as {score?:unknown}).score:undefined)}</li>)}</ul>:<p>Архивные показатели по режимам не сохранены.</p>}
      {pdfPath?<a className="inline-block underline" href={pdfPath}>Скачать PDF с архивными показателями</a>:null}
    </section><SavedReportAnswers answers={answers}/>
  </>
}
