import { depth, summarize, type Attempt, type RepeatPanel } from "../../lib/analysis/paid-series"
import { measureResponse } from "../../lib/analysis/measure-response"
import { analysisFingerprint, cachedAnalysisStage } from "../../lib/analysis/stage-cache"
import { currentAnswerProvenance, type CurrentAnswerRow } from "../../lib/analysis/current-answer-evidence"
import type { QuestionCard } from "../../lib/questions/question-cards"
import type { SourceEvidence } from "../../lib/analysis/source-evidence"
import { classifyProbeError } from "../../lib/ai-clients/provider-error"
import { fundedPlatforms } from "../funding-gate"

export async function collectPanel(
  job: { id: string; tier: string; market: string },
  questions: string[],
  platforms: string[],
  cards: QuestionCard[],
  rows: CurrentAnswerRow[],
  snapshot: unknown,
) {
  const limits = depth(job.tier)
  const search = job.market === "by" ? "OPENAI_SEARCH_BY_RU" : "OPENAI_SEARCH_RU_RU"
  const key = analysisFingerprint([
    1,
    questions,
    platforms,
    cards,
    limits,
    search,
    rows.map((r) => r.id).sort(),
  ])
  return cachedAnalysisStage<RepeatPanel>(job.id, "repeats", key, async () => {
    const attempts: Attempt[] = []
    function add(platform: string, query: string, trial: number, response: string, e?: SourceEvidence) {
      attempts.push({
        platform,
        query,
        trial,
        response,
        model: e?.responseMetadata?.resolvedModel ?? undefined,
        urls: e?.links.filter((x) => x.origin === "provider_citation").map((x) => x.url),
      })
    }
    for (const r of rows)
      add(r.platform, r.query, 0, r.response, currentAnswerProvenance(job.id, r, snapshot)?.sourceEvidence)
    const deadline = Date.now() + 1500000
    const online = cards
      .filter((c) => c.decision === "accept" && c.mentionRule.metric !== "recognition")
      .slice(0, limits.search)
      .map((c) => c.query)
    await Promise.all(
      [...platforms, search].map(async (platform) => {
        const web = platform === search
        const queue = web
          ? online.map((query) => ({ query, trial: 0 }))
          : Array.from({ length: limits.trials - 1 }, (_, i) =>
              questions.map((query) => ({ query, trial: i + 1 })),
            ).flat()
        let consecutive = 0
        let recovery: Promise<unknown> | undefined
        async function work() {
          while (queue.length && Date.now() < deadline && consecutive < 3) {
            const { query, trial } = queue.shift()!
            try {
              const result = await measureResponse(
                job.id,
                platform,
                query,
                trial,
                web ? "search:paid-v1" : "paid-v1",
                "paid-panel",
              )
              add(platform, query, trial, result.response, result.evidence)
              consecutive = 0
            } catch (e) {
              const reason = classifyProbeError(e).reason
              if (!web && (reason === "payment" || reason === "quota")) {
                recovery ??= fundedPlatforms(job.id, [platform], false, false, true).finally(() => {
                  recovery = undefined
                })
                await recovery
                queue.push({ query, trial })
              }
              consecutive++
            }
          }
        }
        await Promise.all(
          Array.from({ length: web || platform === "GIGACHAT" ? 1 : platform === "GROK" ? 3 : 2 }, work),
        )
      }),
    )
    return summarize(cards, platforms, attempts, limits.trials, search, limits.search)
  })
}
