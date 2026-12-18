import type { GeoReportInput } from "./geo-payload"
import type { GeoReportPayload } from "./geo-payload-types"

export const HISTORICAL_REPORT_TITLE = "Архивный отчёт — прежняя методика"
export const HISTORICAL_REPORT_DESCRIPTION = "Сохранённые показатели относятся к прежней методике. Утверждённый контракт текущего измерения отсутствует: эти числа не являются актуальными GEO-метриками и не используются для динамики."

export function savedReportAnswers(job:Pick<GeoReportInput,"queryResults">,payload:GeoReportPayload){
  const discovery=new Set(payload.discovery.answerIds)
  const recognition=new Set(payload.recognition.answerIds)
  return (job.queryResults??[]).map(row=>({id:row.id,platform:row.platform,query:row.query,response:row.response,
    panel:discovery.has(row.id)?"discovery" as const:recognition.has(row.id)?"recognition" as const:"unassigned" as const,
  }))
}
export type SavedReportAnswer = ReturnType<typeof savedReportAnswers>[number]
