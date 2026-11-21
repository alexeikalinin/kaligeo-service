import { YANDEX_SEARCH_MEASUREMENT_CONFIG, type YandexSearchPlatform } from "./search-config"
import type { AIClient, MeasuredResponse, SearchExecutionEvidence } from "./types"

const obj = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
const str = (value: unknown): string | null => typeof value === "string" && value.trim() ? value : null
function httpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  try { return ["http:", "https:"].includes(new URL(value).protocol) ? value : null } catch { return null }
}
/** This endpoint documents a final JSON object with getPartialResults=false, not a token finish reason. */
export function parseYandexSearchResponse(payload: unknown, requestId: string | null = null, synchronousFinal = false): MeasuredResponse {
  const data = obj(payload), message = obj(data.message)
  const response = message.role === "ROLE_ASSISTANT" && typeof message.content === "string" ? message.content : ""
  const rawSources = Array.isArray(data.sources) ? data.sources : []
  const usedSources: SearchExecutionEvidence["citations"] = []
  const consulted: string[] = []
  let nativeComplete = Array.isArray(data.sources)
  const flagsByUrl = new Map<string, boolean>()
  for (const rawSource of rawSources) {
    const source = obj(rawSource), url = httpUrl(source.url)
    if (!url) { nativeComplete = false; continue }
    consulted.push(url)
    if (typeof source.used !== "boolean") nativeComplete = false
    else {
      if (flagsByUrl.has(url) && flagsByUrl.get(url) !== source.used) nativeComplete = false
      flagsByUrl.set(url, source.used)
    }
    if (source.used === true) usedSources.push({ url, title: str(source.title), startIndex: null, endIndex: null, messageId: null, partIndex: 0 })
  }
  const searches = Array.isArray(data.searchQueries) ? data.searchQueries : []
  const calls = searches.map(obj).filter(q => !!str(q.text)).map(q => ({
    id: str(q.reqId), status: null, action: "search", queries: [str(q.text)!], sources: [...new Set(consulted)],
    sourcesStatus: Array.isArray(data.sources) ? "available" as const : "missing" as const,
  }))
  const fullAnswer = synchronousFinal && response.trim().length > 0
  // Do not derive refusal/safety flags from translated warning text.
  const malformedFlags = [data.isAnswerRejected, data.problematicAnswer, data.isBulletAnswer].some(flag => flag !== undefined && typeof flag !== "boolean")
  const status = !fullAnswer || malformedFlags ? "unknown" : data.isAnswerRejected === true ? "refusal" : data.problematicAnswer === true ? "filtered" : "normal"
  return { response, citations: nativeComplete ? [...new Set(usedSources.map(s => s.url))] : undefined,
    metadata: { completionStatus: status, filterReason: data.problematicAnswer === true ? "problematicAnswer" : null,
      resolvedModel: null, requestId, responseId: null, finishReason: null, truncated: fullAnswer ? false : null,
      refusal: data.isAnswerRejected === true ? true : data.isAnswerRejected === false ? false : null,
      inputTokens: null, outputTokens: null },
    searchExecution: { version: "search-execution-v1", status: !calls.length ? "missing" : fullAnswer ? "completed" : "unknown",
      providerResponseStatus: null,
      providerDiagnostics: {
        isBulletAnswer: typeof data.isBulletAnswer === "boolean" ? data.isBulletAnswer : null,
        isAnswerRejected: typeof data.isAnswerRejected === "boolean" ? data.isAnswerRejected : null,
        problematicAnswer: typeof data.problematicAnswer === "boolean" ? data.problematicAnswer : null,
        fixedMisspellQuery: str(data.fixedMisspellQuery),
        hints: Array.isArray(data.hints) ? data.hints.filter((hint): hint is string => typeof hint === "string") : [],
      },
      calls, citations: usedSources, annotationStatus: nativeComplete ? "available" : "missing",
      actualLocation: null, actualLocale: null } }
}

let nextSlotAt = 0
/** A process-local pacing guard, not an account-wide distributed rate-limit guarantee. */
async function reserveSearchSlot(intervalMs: number, signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("Search request aborted", "AbortError")
  const now = Date.now(), slot = Math.max(now, nextSlotAt)
  nextSlotAt = slot + intervalMs
  const delay = slot - now
  if (!delay) return
  await new Promise<void>((resolve, reject) => {
    const finish = () => { signal?.removeEventListener("abort", abort); resolve() }
    const timeout = setTimeout(finish, delay)
    const abort = () => { clearTimeout(timeout); signal?.removeEventListener("abort", abort); reject(new DOMException("Search request aborted", "AbortError")) }
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
  })
}
export function createYandexSearchClient(platform: YandexSearchPlatform): AIClient {
  const config = YANDEX_SEARCH_MEASUREMENT_CONFIG[platform]
  const configured = () => !!process.env.YANDEX_SEARCH_API_KEY?.trim() && !!process.env.YANDEX_SEARCH_FOLDER_ID?.trim()
  const measured: NonNullable<AIClient["queryMeasured"]> = async (prompt, _systemPrompt, options) => {
    if (!configured()) throw new Error("Yandex Search API key and folder are not configured")
    const folderId = process.env.YANDEX_SEARCH_FOLDER_ID!.trim()
    if (folderId.length > 50 || !prompt.trim() || prompt.length > 16384) throw new Error("Invalid Yandex search request")
    await reserveSearchSlot(config.minimumRequestIntervalMs, options?.signal)
    const result = await fetch("https://searchapi.api.cloud.yandex.net/v2/gen/search", {
      method: "POST", signal: options?.signal,
      headers: { Authorization: `Api-Key ${process.env.YANDEX_SEARCH_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ folderId, messages: [{ content: prompt, role: "ROLE_USER" }],
        searchType: config.searchType, searchFilters: config.searchFilters, getPartialResults: config.getPartialResults,
        enableRichStructuredAnswer: config.enableRichStructuredAnswer, fixMisspell: config.fixMisspell, enableNrfmDocs: config.enableNrfmDocs }),
    })
    if (!result.ok) throw new Error(`Yandex Search HTTP ${result.status}`)
    // JSON parse failure, arrays/NDJSON, missing assistant message or search queries stay unusable.
    return parseYandexSearchResponse(await result.json(), result.headers.get("x-request-id"), true)
  }
  return { name: `Yandex generative Search API (${config.requestedLocale})`, isConfigured: configured,
    queryMeasured: measured, async query(prompt, systemPrompt, options) { return (await measured(prompt, systemPrompt, options)).response } }
}
export const YANDEX_SEARCH_AI_CLIENTS: Record<YandexSearchPlatform, AIClient> = {
  YANDEX_SEARCH_BE_RU: createYandexSearchClient("YANDEX_SEARCH_BE_RU"),
  YANDEX_SEARCH_RU_RU: createYandexSearchClient("YANDEX_SEARCH_RU_RU"),
}
