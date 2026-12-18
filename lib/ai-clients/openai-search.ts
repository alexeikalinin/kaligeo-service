import { captureAiUsage } from "../analysis/ai-meter"
import { responseMetadata } from "./response-metadata"
import { OPENAI_SEARCH_MEASUREMENT_CONFIG, type OpenAISearchPlatform } from "./search-config"
import { measurementSystemPrompt } from "./measurement-config"
import type { AIClient, MeasuredResponse, SearchExecutionEvidence, SearchBillingEvidence } from "./types"
const obj = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
const str = (value: unknown): string | null => typeof value === "string" && value.trim() ? value : null
const arr = (value: unknown): unknown[] => Array.isArray(value) ? value : []
function url(value: unknown): string | null {
  if (typeof value !== "string") return null
  try { return ["http:", "https:"].includes(new URL(value).protocol) ? value : null } catch { return null }
}
function billingEvidence(data:Record<string,unknown>):SearchBillingEvidence{
  const usage=obj(data.usage),inputDetails=obj(usage.input_tokens_details),writeDetails=obj(inputDetails.cache_write_tokens_details),outputDetails=obj(usage.output_tokens_details)
  const reasons:string[]=[]
  const count=(value:unknown,key:string,required=true):number|null=>{
    if(typeof value==="number"&&Number.isSafeInteger(value)&&value>=0)return value
    if(required||value!==undefined&&value!==null)reasons.push(`${value===undefined||value===null?"missing":"invalid"}-${key}`)
    return null
  }
  const token=(value:unknown,key:string):string|null=>{
    if(typeof value==="string"&&/^[a-zA-Z0-9_-]{1,100}$/.test(value))return value
    reasons.push(`${value===undefined||value===null?"missing":"invalid"}-${key}`);return null
  }
  const serviceTier=token(data.service_tier,"service-tier"),promptCacheRetention=token(data.prompt_cache_retention,"prompt-cache-retention")
  const inputTokens=count(usage.input_tokens,"input-tokens"),outputTokens=count(usage.output_tokens,"output-tokens"),totalTokens=count(usage.total_tokens,"total-tokens",false)
  const cachedInputTokens=count(inputDetails.cached_tokens,"cached-input-tokens"),cacheWriteInputTokens=count(inputDetails.cache_write_tokens,"cache-write-input-tokens")
  const ttl30mTokens=count(writeDetails.ttl_30m_tokens,"ttl30m-tokens"),ttl12hTokens=count(writeDetails.ttl_12h_tokens,"ttl12h-tokens")
  const reasoningOutputTokens=count(outputDetails.reasoning_tokens,"reasoning-output-tokens",false)
  if(inputTokens!==null&&cachedInputTokens!==null&&cacheWriteInputTokens!==null&&(cachedInputTokens>inputTokens||cacheWriteInputTokens>inputTokens-cachedInputTokens))reasons.push("inconsistent-input-breakdown")
  if(cacheWriteInputTokens!==null&&ttl30mTokens!==null&&ttl12hTokens!==null&&(ttl30mTokens>cacheWriteInputTokens||ttl12hTokens!==cacheWriteInputTokens-ttl30mTokens))reasons.push("inconsistent-cache-write-breakdown")
  if(totalTokens!==null&&inputTokens!==null&&outputTokens!==null&&(inputTokens>totalTokens||outputTokens!==totalTokens-inputTokens))reasons.push("inconsistent-total-tokens")
  if(outputTokens!==null&&reasoningOutputTokens!==null&&reasoningOutputTokens>outputTokens)reasons.push("inconsistent-reasoning-tokens")
  const ordinaryInputTokens=reasons.length===0&&inputTokens!==null&&cachedInputTokens!==null&&cacheWriteInputTokens!==null?inputTokens-cachedInputTokens-cacheWriteInputTokens:null
  return{version:"openai-billing-evidence-v1",status:reasons.length?"unknown":"reported",serviceTier,promptCacheRetention,inputTokens,outputTokens,totalTokens,cachedInputTokens,cacheWriteInputTokens,cacheWriteTokensDetails:{ttl30mTokens,ttl12hTokens},ordinaryInputTokens,reasoningOutputTokens,reasons}
}
/** Only URL annotations are native citations. Consulted search sources remain separate. */
export function parseSearchResponse(payload: unknown, requestId: string | null = null): MeasuredResponse {
  const data = obj(payload), output = arr(data.output)
  const messages = output.map(obj).filter(item => item.type === "message" && item.role === "assistant")
  const texts: string[] = [], citations: SearchExecutionEvidence["citations"] = []
  let annotationsComplete = true, refusal = false
  for (const message of messages) {
    for (const [partIndex, raw] of arr(message.content).entries()) {
      const part = obj(raw)
      if (part.type === "refusal") { refusal = true; texts.push(str(part.refusal) ?? ""); continue }
      if (part.type !== "output_text" || typeof part.text !== "string") continue
      texts.push(part.text)
      if (!Array.isArray(part.annotations)) annotationsComplete = false
      for (const rawAnnotation of arr(part.annotations)) {
        const a = obj(rawAnnotation)
        if (a.type !== "url_citation") continue
        const link = url(a.url)
        if (!link) { annotationsComplete = false; continue }
        const spanValid = Number.isInteger(a.start_index) && Number.isInteger(a.end_index) && Number(a.start_index) >= 0 && Number(a.end_index) > Number(a.start_index) && Number(a.end_index) <= part.text.length
        citations.push({ url: link, title: str(a.title), startIndex: spanValid ? Number(a.start_index) : null, endIndex: spanValid ? Number(a.end_index) : null, messageId: str(message.id), partIndex })
      }
    }
  }
  const calls = output.map(obj).filter(item => item.type === "web_search_call").map(item => {
    const action = obj(item.action)
    const queries = Array.isArray(action.queries) ? action.queries.filter((v): v is string => typeof v === "string") : typeof action.query === "string" ? [action.query] : []
    return { id: str(item.id), status: str(item.status), action: str(action.type), queries,
      sources: arr(action.sources).flatMap(s => { const link = url(obj(s).url); return link ? [link] : [] }),
      sourcesStatus: Array.isArray(action.sources) ? "available" as const : "missing" as const }
  })
  const searchStatus = !calls.length ? "missing" : calls.some(c => c.status === "failed") ? "failed" : calls.every(c => c.id && c.status === "completed" && ["search", "open_page", "find_in_page"].includes(c.action ?? "")) && calls.some(c => c.action === "search") ? "completed" : "unknown"
  const responseStatus = str(data.status), reason = str(obj(data.incomplete_details).reason)
  // A top-level completed response does not establish that every output message finished.
  const finishReason = responseStatus === "completed" && (!messages.length || messages.some(m => m.status !== "completed")) ? "unknown" : responseStatus === "incomplete" && reason ? `incomplete:${reason}` : responseStatus
  const usage = obj(data.usage)
  const metadata = responseMetadata({ dialect: "openai-responses", model: data.model, id: requestId, responseId: data.id,
    finishReason, refusal: finishReason === "completed" && refusal ? true : undefined,
    inputTokens: usage.input_tokens, outputTokens: usage.output_tokens })
  const annotationsAvailable = annotationsComplete && messages.some(m => arr(m.content).some(p => obj(p).type === "output_text"))
  return { response: texts.join("\n"), citations: annotationsAvailable ? [...new Set(citations.map(c => c.url))] : undefined, metadata,
    searchExecution: { version: "search-execution-v1", status: searchStatus, providerResponseStatus: responseStatus, billingEvidence:billingEvidence(data), calls, citations,
      annotationStatus: annotationsAvailable ? "available" : "missing", actualLocation: null, actualLocale: null } }
}
export function createSearchClient(platform: OpenAISearchPlatform): AIClient {
  const config = OPENAI_SEARCH_MEASUREMENT_CONFIG[platform]
  const measured: NonNullable<AIClient["queryMeasured"]> = async (prompt, systemPrompt = measurementSystemPrompt(platform), options) => {
    if (!process.env.OPENAI_API_KEY) throw new Error("OpenAI search API key not configured")
    const result = await fetch("https://api.openai.com/v1/responses", {
      method: "POST", signal: options?.signal,
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: config.model, instructions: systemPrompt, input: prompt,
        tools: [{ type: config.tool, external_web_access: config.externalWebAccess, search_context_size: config.searchContextSize, user_location: config.userLocation }],
        tool_choice: config.toolChoice, include: ["web_search_call.action.sources"], max_tool_calls: config.maxToolCalls,
        max_output_tokens: config.maxOutputTokens, reasoning: { effort: config.reasoningEffort }, store: config.store,
        service_tier: config.serviceTier, prompt_cache_options: config.promptCacheOptions }),
    })
    if (!result.ok) throw new Error(`OpenAI search HTTP ${result.status}`)
    const response = parseSearchResponse(await result.json(), result.headers.get("x-request-id"))
    captureAiUsage({ inputTokens: response.metadata.inputTokens ?? undefined, outputTokens: response.metadata.outputTokens ?? undefined })
    return response
  }
  return { name: `OpenAI Responses web search (${config.requestedLocale})`, isConfigured: () => !!process.env.OPENAI_API_KEY,
    queryMeasured: measured, async query(prompt, systemPrompt, options) { return (await measured(prompt, systemPrompt, options)).response } }
}
export const SEARCH_AI_CLIENTS: Record<OpenAISearchPlatform, AIClient> = {
  OPENAI_SEARCH_BY_RU: createSearchClient("OPENAI_SEARCH_BY_RU"),
  OPENAI_SEARCH_RU_RU: createSearchClient("OPENAI_SEARCH_RU_RU"),
  OPENAI_SEARCH_US_EN: createSearchClient("OPENAI_SEARCH_US_EN"),
}
