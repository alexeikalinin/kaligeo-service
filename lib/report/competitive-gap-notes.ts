import type { GeoReportPayload } from "./geo-payload-types"

export const COMPETITIVE_GAP_DISPLAY_VERSION="competitive-gap-display-v1" as const
type Summary=GeoReportPayload["evidence"]["competitiveGaps"]
const states={"human-reviewed-limited-gap":"Тема подтверждена у конкурента, но не обнаружена на выбранной странице клиента","no-gap-observed":"Тема обнаружена на выбранной странице клиента","unknown":"N/A — недостаточно доказательств","stale":"N/A — доказательства или область изменились","invalid":"N/A — контракт доказательств не подтверждён"}

/** Shared by web/HTML/PDF/PPTX. Receives only the server-revalidated safe projection. */
export function competitiveGapNotes(summary:Summary):string[]{
 if(!summary)return[]
 const notes=[...summary.notes]
 for(const entry of summary.entries){
  notes.push(`Конкурентная тема «${entry.topic??"область не подтверждена"}»: ${states[entry.state]}. Оценка относится только к явно выбранным сохранённым страницам.`)
  for(const source of entry.evidence)notes.push(`Источник темы: участник ${source.participantId}; ${source.url}; снимок ${source.capturedAt}${source.finalUrl!==source.url?`; после переходов ${source.finalUrl}`:""}.`)
  if(entry.state==="human-reviewed-limited-gap"&&entry.action){const action=entry.action
   notes.push(`Адресное действие по теме «${entry.topic}»: ${action.url}. ${action.change} Ожидаемая GEO-метрика: ${action.expectedGeoMetric}. Эффект — гипотеза; рост не установлен. Повторная проверка: ${action.verification}`)
  }
 }
 return notes
}
