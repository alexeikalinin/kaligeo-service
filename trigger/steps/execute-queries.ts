import { persistMeasuredAnswer } from "../../lib/analysis/answer-provenance"
import { measureResponse } from "../../lib/analysis/measure-response"
import { journalEnabled } from "../../lib/analysis/measurement-journal"
import type { Platform, Prisma } from "@prisma/client"
import { answerId } from "../../lib/analysis/audit-integrity"
import { AI_CLIENTS } from "../../lib/ai-clients"
import { extractMentions } from "../../lib/analysis/extract-mentions"
import { classifyMentionContext } from "../../lib/analysis/mention-extraction"
import { classifyProbeError,type FailureReason } from "../../lib/ai-clients/provider-error"

export interface QueryExecutionFailure {query:string;error:string;reason:FailureReason|"unconfigured";httpStatus?:number;skipped?:boolean}

export interface QueryExecutionResult {
  platform: string
  query: string
  response: string
  brandMentioned: boolean
  competitors: string[]
  sources: string[]
  sentiment: string
  positionScore: number
}

export async function executeQueriesOnPlatform(
  jobId: string,
  queries: string[],
  platform: string,
  companyName: string,
  websiteUrl: string,
  competitors: string[],
  execution: { trial?: number; project?: boolean } = {}
): Promise<{ results: QueryExecutionResult[]; failures: QueryExecutionFailure[] }> {
  const trial = execution.trial ?? 0
  if (!Number.isInteger(trial) || trial < 0) throw new Error("Invalid trial")
  if (trial > 0 && (!journalEnabled() || execution.project !== false)) throw new Error("Repeated trials require journal and a separate projection")
  const aiClient = AI_CLIENTS[platform]
  if (!aiClient) throw new Error(`Unknown platform: ${platform}`)


  const results: QueryExecutionResult[] = []
  const failures: QueryExecutionFailure[] = []
  if(aiClient.isConfigured&&!aiClient.isConfigured())return {results,failures:queries.map(query=>({query,error:"Не настроено подключение к платформе.",reason:"unconfigured",skipped:true}))}

  let consecutiveFailures = 0
  for (const [queryIndex, query] of queries.entries()) {
    try {
      const answer = await measureResponse(jobId,platform,query,trial)
      const response = answer.response
      const citationsFromApi = answer.evidence.nativeSupported
        ? answer.evidence.links.filter(link => link.origin === "provider_citation").map(link => link.url) : undefined
      const mentions = extractMentions(response, companyName, websiteUrl, competitors, citationsFromApi)

      const mentionContext = classifyMentionContext(
        response,
        companyName,
        mentions.positionScore,
        mentions.sentiment
      )

      const result: QueryExecutionResult = {
        platform,
        query,
        response,
        brandMentioned: mentions.brandMentioned,
        competitors: mentions.competitors,
        sources: mentions.sources,
        sentiment: mentions.sentiment,
        positionScore: mentions.positionScore,
      }

      // Persist immediately so we don't lose data on crashes
      if (execution.project !== false) await persistMeasuredAnswer({
          id: answerId(jobId, platform, query),
          jobId,
          platform: platform as Platform,
          query,
          response,
          createdAt: answer.observedAt,
          brandMentioned: mentions.brandMentioned,
          competitors: mentions.competitors,
          sources: mentions.sources,
          sentiment: mentions.sentiment,
          positionScore: mentions.positionScore,
          sourceCategories: mentions.sourceCategories as Prisma.InputJsonValue,
          mentionContext: mentionContext ?? undefined,
      },answer.measurement)

      results.push(result)
      consecutiveFailures = 0

      // Small delay to avoid rate limits
      await sleep(300)
    } catch (error) {
      const failure=classifyProbeError(error)
      failures.push({ query, error:failure.message,reason:failure.reason,...(failure.httpStatus?{httpStatus:failure.httpStatus}:{}) })
      console.error(`[platform-query] ${platform}: ${failure.reason}`)
      consecutiveFailures++
      // A broken connection or key should not cost one failed call per question.
      if (["payment","quota","authentication","access"].includes(failure.reason)||consecutiveFailures >= 3) {
        failures.push(...queries.slice(queryIndex + 1).map(query => ({ query,error:"Пропущен после отказа платформы; остальные платформы проверяются отдельно.",reason:failure.reason,...(failure.httpStatus?{httpStatus:failure.httpStatus}:{}),skipped:true })))
        break
      }
    }
  }

  return { results, failures }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
