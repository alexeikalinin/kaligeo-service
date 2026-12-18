import {sameMeasurementScope} from "../analysis/measurement-series"
import { classifyProbeError, type FailureReason } from "../ai-clients/provider-error"
import { reportedModel } from "../analysis/model-identity"
import { approvedMonitoringPanel } from "../analysis/monitoring-panel"
import { measureResponse } from "../analysis/measure-response"
import { journalEnabled } from "../analysis/measurement-journal"
import { responseEligibility } from "../ai-clients/response-metadata"
import type { SourceEvidence } from "../analysis/source-evidence"
import { createMeasurementPassport, readMeasurementPassport } from "../analysis/measurement-passport"
/** Limited fixed-panel diagnostic. Never extrapolates the full audit score. */
import { prisma } from "../prisma"
import { AI_CLIENTS } from "../ai-clients"
import { literalMention } from "../analysis/entity-visibility"
import type { QuestionCard } from "../questions/question-cards"

export type AlertLevel = "ok" | "warn" | "critical" | "insufficient_data" | "needs_confirmation"
export interface PlatformSpotResult {
  platform: string
  queriesPlanned: number
  queriesChecked: number
  failures: number
  skipped: number
  stoppedReason?: FailureReason | "model_identity"
  mentionsBefore: number
  mentionsNow: number
  mentionRateBefore: number | null
  mentionRateNow: number | null
  delta: number | null
}
export interface MonitoringResult {
  jobId: string
  companyName: string
  baselineScore: number
  /** Deprecated: a small panel cannot estimate the full audit score. */
  estimatedCurrentScore: null
  scoreDelta: null
  panelBaselineRate: number | null
  panelCurrentRate: number | null
  panelDelta: number | null
  coverage: number
  alertLevel: AlertLevel
  platformResults: PlatformSpotResult[]
  summary: string
  checkedAt: string
}

export async function runMonitoringAgent(jobId: string, cycleKey = new Date().toISOString().slice(0,10)): Promise<MonitoringResult> {
  const job = await prisma.auditJob.findUniqueOrThrow({
    where: { id: jobId },
    include: { report: true, queryResults: { orderBy: { createdAt: "asc" } } },
  })
  if (!job.report) throw new Error(`[monitoring-agent] Нет отчёта для jobId=${jobId}`)
  const result: MonitoringResult = {
    jobId, companyName: job.companyName, baselineScore: job.report.overallScore,
    estimatedCurrentScore: null, scoreDelta: null,
    panelBaselineRate: null, panelCurrentRate: null, panelDelta: null,
    coverage: 0, alertLevel: "insufficient_data", platformResults: [],
    summary: "Недостаточно данных: требуется аудит с утверждёнными правилами измерения сущностей.",
    checkedAt: new Date().toISOString(),
  }
  if(job.status!=="COMPLETED"){result.summary="Проверка не запущена: baseline аудит не завершён.";return result}
  const snapshot = job.analysisSnapshot as { questionCards?: QuestionCard[]; scoreVersion?: string;entityMeasurementVersion?:string } | null
  if (snapshot?.scoreVersion !== "entity-frequency-v1" || !Array.isArray(snapshot.questionCards)) return result
  if(!Array.isArray(job.generatedQueries)||job.generatedQueries.some(q=>typeof q!=="string"||!q.trim())||new Set(job.generatedQueries).size!==job.generatedQueries.length){
    result.summary="Сохранённая панель вопросов невалидна. Проверка не запущена.";return result
  }
  const currentQueries=job.generatedQueries as string[]
  const currentCards=snapshot.questionCards.filter(c=>currentQueries.includes(c.query))
  if(currentQueries.some(query=>currentCards.filter(c=>c.query===query&&c.decision==="accept").length!==1)){result.summary="Текущая панель не имеет однозначных утверждённых карточек. Проверка не запущена.";return result}
  const passport = readMeasurementPassport(job.analysisSnapshot)
  if (!passport || passport.hash !== createMeasurementPassport(job.selectedPlatforms, (job.generatedQueries as string[]) ?? []).hash) {
    result.summary = "Конфигурация измерения изменилась. Нужен новый baseline; сравнение не выполнено."
    return result
  }
  if(!journalEnabled()||!job.aiBudgetUsd||job.aiBudgetUsd<=0){
    result.summary="Проверка не запущена: требуются журнал измерений и явный бюджет аудита."
    return result
  }
  const panel=approvedMonitoringPanel(job.analysisSnapshot,currentQueries)
  if(!panel){result.summary="Короткая панель не покрывает актуальный утверждённый план: проверьте карту, вопросы, назначения, потребности и географию. Требуется полный повторный аудит или согласование панели.";return result}
  if(snapshot.entityMeasurementVersion!==panel.entityMeasurementVersion){result.summary="Правила сущностей baseline изменились. Требуется новый baseline, сравнение не выполнено.";return result}
  const cards=panel.cards
  const runKey=`monitor:${cycleKey}:${panel.hash}`
  const origin=(job.analysisSnapshot as {baselineSourceJobId?:string}|null)?.baselineSourceJobId
  if(origin){
    const original=await prisma.auditJob.findUnique({where:{id:origin}})
    if(!original||original.status!=="COMPLETED"||!job.clientId||!sameMeasurementScope(job,original)){
      result.summary="Не удалось подтвердить владельца или сопоставимость исходного аудита. Запросы не отправлены."
      return result
    }
  }
  const baselineRows=await prisma.measurementObservation.findMany({where:{jobId:origin??jobId,runKey:"audit",trial:0,status:"COMPLETED"}})
  const platforms = [...new Set(job.selectedPlatforms)].sort()
  if (!cards.length || !platforms.length) return result
  let totalPlanned = 0, totalChecked = 0
  for (const platform of platforms) {
    const selected = cards
    const row: PlatformSpotResult = { platform, queriesPlanned: selected.length, queriesChecked: 0, failures: 0, skipped: 0,
      mentionsBefore: 0, mentionsNow: 0, mentionRateBefore: null, mentionRateNow: null, delta: null }
    totalPlanned += selected.length
    const client = AI_CLIENTS[platform]
    const baselineModels=new Set(selected.map(card=>{
      const rows=baselineRows.filter(r=>r.platform===platform&&r.query===card.query)
      return rows.length===1?reportedModel(rows[0].sourceEvidence):null
    }))
    const baselineModelKnown=baselineModels.size===1&&!baselineModels.has(null)
    let consecutiveFailures=0
    for (const card of selected) {
      if(row.stoppedReason){row.failures++;row.skipped++;continue}
      const candidates=baselineRows.filter(r=>r.platform===platform&&r.query===card.query)
      const baseline=candidates.length===1?candidates[0]:null
      if (!baselineModelKnown || !baseline?.response?.trim() || !responseEligibility((baseline.sourceEvidence as unknown as SourceEvidence|null)?.responseMetadata,baseline.response).mention || !client?.isConfigured()) { row.failures++; continue }
      const beforeModel=reportedModel(baseline.sourceEvidence)
      if(!beforeModel){row.failures++;continue}
      const baselineResponse=baseline.response
      try {
        const measured=await measureResponse(jobId,platform,card.query,0,runKey)
        const afterModel=reportedModel(measured.evidence)
        if(!afterModel||beforeModel!==afterModel){row.failures++;row.stoppedReason="model_identity";continue}
        const response=measured.response
        if (!response.trim()) { row.failures++; continue }
        consecutiveFailures=0
        row.queriesChecked++
        if (card.mentionRule.names.some(n => literalMention(baselineResponse, n) >= 0)) row.mentionsBefore++
        if (card.mentionRule.names.some(n => literalMention(response, n) >= 0)) row.mentionsNow++
      } catch (error) {
        row.failures++
        const failure=classifyProbeError(error)
        consecutiveFailures++
        // Stop repeated spending on a broken platform; keep the other modes
        // and the full planned denominator, never turn skipped cells into zeroes.
        if(["payment","quota","authentication","access"].includes(failure.reason)||consecutiveFailures>=3)row.stoppedReason=failure.reason
      }
    }
    totalChecked += row.queriesChecked
    // Incomplete panels are diagnostic only; do not compare their biased subset.
    if (row.queriesChecked === row.queriesPlanned) {
      row.mentionRateBefore = row.mentionsBefore / row.queriesChecked
      row.mentionRateNow = row.mentionsNow / row.queriesChecked
      row.delta = row.mentionRateNow - row.mentionRateBefore
    }
    result.platformResults.push(row)
  }
  result.coverage = totalPlanned ? totalChecked / totalPlanned : 0
  if (result.coverage !== 1) {
    result.summary = `Недостаточно данных: сопоставимы ${totalChecked} из ${totalPlanned} ответов. Требуются полнота ответа и одинаковый известный идентификатор модели. Снижение видимости не установлено.`
    return result
  }
  const rows = result.platformResults
  result.panelBaselineRate = rows.reduce((s, r) => s + r.mentionRateBefore!, 0) / rows.length
  result.panelCurrentRate = rows.reduce((s, r) => s + r.mentionRateNow!, 0) / rows.length
  result.panelDelta = result.panelCurrentRate - result.panelBaselineRate
  result.alertLevel = result.panelDelta < 0 ? "needs_confirmation" : "ok"
  result.summary = `Ограниченная проверка: ${totalChecked} ответов, ${panel.groups} групп утверждённого плана (сущность/аудитория/потребность/intent/география); это не репрезентативная оценка рынка. Частота упоминаний на панели: ${Math.round(result.panelBaselineRate * 100)}% → ${Math.round(result.panelCurrentRate * 100)}%. ${result.panelDelta < 0 ? "Снижение требует повторного подтверждения." : "Снижение на этой панели не обнаружено."} Общий балл аудита не пересчитывался.`
  return result
}
