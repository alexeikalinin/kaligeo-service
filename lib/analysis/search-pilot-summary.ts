import { literalMention } from "./entity-visibility"
import { responseEligibility } from "../ai-clients/response-metadata"
import { calculateCitationMetrics } from "./citation-metrics"
import { summarizeModelIdentity } from "./model-identity"
import type { SourceEvidence } from "./source-evidence"
export interface SearchPilotPlan {
  version: "search-pilot-v1"
  hash: string
  platform: string
  passportHash: string
  sourcePassportHash: string
  panelHash: string
  questions: {query:string;names:string[];entityId:string;audienceId:string;intent:string;metric:string}[]
  runKey: string
}
interface Observation {platform:string;query:string;runKey:string;trial:number;status:string;response:string|null;sourceEvidence:unknown}
export function summarizeSearchPilot(plan: SearchPilotPlan, observations: Observation[], websiteUrl: string, trial: number) {
  let eligible = 0, mentions = 0
  for (const question of plan.questions) {
    const rows = observations.filter(r => r.platform === plan.platform && r.query === question.query && r.runKey === plan.runKey && r.trial === trial && r.status === "COMPLETED")
    if (rows.length !== 1) continue
    const row = rows[0], evidence = row.sourceEvidence as SourceEvidence | null
    if (evidence?.searchExecution?.status !== "completed" || !responseEligibility(evidence.responseMetadata, row.response ?? "").mention) continue
    eligible++
    if (question.names.some(name => literalMention(row.response ?? "", name) >= 0)) mentions++
  }
  const safeRows = observations.map(r => ({...r,sourceEvidence:(r.sourceEvidence as SourceEvidence | null)?.searchExecution?.status === "completed" ? r.sourceEvidence : null}))
  return { version: "search-pilot-summary-v1" as const, planHash: plan.hash, trial, planned: plan.questions.length, eligible, mentions,
    coverage: plan.questions.length ? eligible / plan.questions.length : 0,
    mentionRate: eligible === plan.questions.length && eligible > 0 ? 100 * mentions / eligible : null,
    citationMetrics: calculateCitationMetrics(plan.questions.map(q => ({ platform: plan.platform, query: q.query })), safeRows, websiteUrl, { runKey: plan.runKey, trial }),
    modelIdentity: summarizeModelIdentity([plan.platform], plan.questions.map(q => q.query), plan.passportHash, observations, trial, plan.runKey),
    limitation: "Операторский пилот API web search на ограниченной панели; не проверка ChatGPT Search, AI Overviews или Поиска с Алисой. Результат не входит в общий индекс аудита. Запрошенные язык/местоположение не подтверждают фактическую локализацию ответа." }
}
export function searchPilotNotes(snapshot: unknown): string[] {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return []
  const notes: string[] = []
  for (const [key, raw] of Object.entries(snapshot)) {
    if (!key.startsWith("searchPilot_") || !raw || typeof raw !== "object") continue
    const record = raw as {plan?:SearchPilotPlan} & Record<string, unknown>
    if (record.plan?.version !== "search-pilot-v1") continue
    for (const value of Object.values(record)) {
      const s = value as ReturnType<typeof summarizeSearchPilot> | null
      if (s?.version !== "search-pilot-summary-v1" || s.planHash !== record.plan.hash) continue
      const citation = s.citationMetrics.platforms[0]
      const identity = s.modelIdentity.platforms[0]
      const passport = record.passport as {surfaces?:{requestedLocale?:string;userLocation?:unknown}[]} | undefined
      const surface=passport?.surfaces?.[0]
      notes.push(`${record.plan.platform}, пилот, проба ${s.trial}, запрошены ${surface?.requestedLocale??"язык неизвестен"} / ${JSON.stringify(surface?.userLocation??null)}, модель из ответа ${identity?.models.join(", ")||"не сообщена"}: пригодно ${s.eligible}/${s.planned}; упоминания ${s.mentionRate === null ? "N/A" : `${s.mentions}/${s.eligible} (${Math.round(s.mentionRate)}%)`}; цитирование собственного сайта ${citation?.ownedCitationRate == null ? "N/A" : `${citation.ownedAnswers}/${citation.eligible} (${citation.ownedCitationRate}%)`}. ${s.limitation}`)
    }
  }
  return notes
}
