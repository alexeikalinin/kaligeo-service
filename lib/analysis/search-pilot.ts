import { createHash } from "node:crypto"
import { prisma } from "../prisma"
import { mapHash, type BusinessMap } from "../questions/business-map"
import { assertCardsApproved, type QuestionCard } from "../questions/question-cards"
import { isQuestionSetApproved, type QuestionReview } from "../questions/review"
import { isSearchPlatform, SEARCH_MEASUREMENT_CONFIG } from "../ai-clients/search-config"
import { SEARCH_AI_CLIENTS } from "../ai-clients/search-clients"
import { createMeasurementPassport, readMeasurementPassport } from "./measurement-passport"
import { journalEnabled } from "./measurement-journal"
import { measureResponse } from "./measure-response"
import { monitoringPanel } from "./monitoring-panel"
import { summarizeSearchPilot, type SearchPilotPlan } from "./search-pilot-summary"

/** Explicit operator task only. Idempotent delivery reuses the same journal run/trial. */
export async function runSearchPilot(jobId: string, platform: string, trial = 0) {
  if (process.env.SEARCH_PILOT_ENABLED !== "true" || !journalEnabled()) throw new Error("Search pilot requires explicit flags and journal migration")
  if (!isSearchPlatform(platform) || !Number.isInteger(trial) || trial < 0 || trial > 2) throw new Error("Invalid search pilot preset or trial")
  if (!SEARCH_AI_CLIENTS[platform].isConfigured()) throw new Error("Search provider is not configured")
  const job = await prisma.auditJob.findUniqueOrThrow({ where: { id: jobId } })
  if (job.status !== "COMPLETED" || !job.aiBudgetUsd || job.aiBudgetUsd <= 0) throw new Error("Search pilot requires completed audit and explicit budget")
  const snapshot = job.analysisSnapshot as ({businessMap?:BusinessMap;businessMapReview?:{state:string;hash:string};questionCards?:QuestionCard[];questionReview?:QuestionReview} & Record<string, unknown>) | null
  const sourcePassport = readMeasurementPassport(snapshot)
  const queries = job.generatedQueries
  if (!sourcePassport || !snapshot?.businessMap || !snapshot.questionCards || !Array.isArray(queries) || queries.some(q => typeof q !== "string" || !q.trim() || q.length > 1000) || !isQuestionSetApproved(queries as string[], snapshot.questionReview) || snapshot.businessMapReview?.state !== "approved" || snapshot.businessMapReview.hash !== mapHash(snapshot.businessMap)) throw new Error("Search pilot requires approved business map and questions")
  if (sourcePassport.hash !== createMeasurementPassport(job.selectedPlatforms, queries as string[]).hash) throw new Error("Baseline request configuration changed")
  assertCardsApproved(snapshot.questionCards, queries as string[], snapshot.businessMap)
  const panel = monitoringPanel(snapshot.questionCards)
  if (!panel) throw new Error("Search pilot cannot cover approved groups within five questions")
  const passport = createMeasurementPassport([platform], panel.cards.map(c => c.query))
  const questions = panel.cards.map(c => ({ query: c.query, names: [...c.mentionRule.names], entityId: c.entityId, audienceId: c.audienceId, intent: c.intent, metric: c.mentionRule.metric }))
  const contract = { version: "search-pilot-v1" as const, platform, passportHash: passport.hash, sourcePassportHash: sourcePassport.hash, panelHash: panel.hash, questions }
  const hash = createHash("sha256").update(JSON.stringify(contract)).digest("hex")
  const plan: SearchPilotPlan = { ...contract, hash, runKey: `search:${hash}` }
  const key = `searchPilot_${platform}`
  // Freeze the plan before any paid calls; never overwrite another trial's summary.
  const frozen = await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=COALESCE("analysisSnapshot",'{}'::jsonb)||jsonb_build_object(${key}::text,COALESCE("analysisSnapshot"->${key}::text,${JSON.stringify({plan,passport})}::jsonb)) WHERE id=${jobId} AND "generatedQueries"=${JSON.stringify(queries)}::jsonb AND "analysisSnapshot"->'questionCards'=${JSON.stringify(snapshot.questionCards)}::jsonb AND "analysisSnapshot"->'questionReview'->>'state'='approved' AND "analysisSnapshot"->'questionReview'->>'hash'=${snapshot.questionReview!.hash} AND "analysisSnapshot"->'businessMapReview'->>'state'='approved' AND "analysisSnapshot"->'businessMapReview'->>'hash'=${snapshot.businessMapReview.hash} AND "analysisSnapshot"->'measurementPassport'->>'hash'=${sourcePassport.hash} AND ("analysisSnapshot"->${key}::text IS NULL OR "analysisSnapshot"->${key}::text->'plan'->>'hash'=${hash})`
  if (frozen !== 1) throw new Error("Search pilot contract changed; create a new audit")
  const outcomes: {query:string;status:"eligible"|"unavailable"}[] = []
  for (const card of panel.cards) {
    try { await measureResponse(jobId, platform, card.query, trial, plan.runKey); outcomes.push({query:card.query,status:"eligible"}) }
    catch { outcomes.push({query:card.query,status:"unavailable"}) }
  }
  const observations = await prisma.measurementObservation.findMany({ where: { jobId, platform, runKey: plan.runKey, trial, status: "COMPLETED" } })
  const summary = summarizeSearchPilot(plan, observations, job.websiteUrl, trial)
  const summaryKey = `summary_${trial}`
  const saved = await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set("analysisSnapshot",ARRAY[${key}::text],("analysisSnapshot"->${key}::text)||jsonb_build_object(${summaryKey}::text,${JSON.stringify(summary)}::jsonb)) WHERE id=${jobId} AND "analysisSnapshot"->${key}::text->'plan'->>'hash'=${hash}`
  if (saved !== 1) throw new Error("Search pilot contract unavailable while saving summary")
  return { plan, passport, summary, outcomes, evidence: observations.map(o=>({observationId:o.id,query:o.query,response:o.response,sourceEvidence:o.sourceEvidence,observedAt:o.observedAt})), plannedEstimateUsd: questions.length * SEARCH_MEASUREMENT_CONFIG[platform].reserveUsd }
}
