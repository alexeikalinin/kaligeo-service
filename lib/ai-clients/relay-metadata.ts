import { responseMetadata } from "./response-metadata"
import type { MeasuredResponse } from "./types"
const object = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null
const text = (value: unknown): string | undefined => typeof value === "string" && value.trim() ? value : undefined
/** Yandex REST int64 counters are strings; never coerce null, booleans or empty strings to zero. */
function tokenCount(value: unknown): number | undefined {
  if (typeof value === "string" && !/^\d+$/.test(value)) return undefined
  if (typeof value !== "number" && typeof value !== "string") return undefined
  const n = Number(value)
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined
}
/** Supported relay envelopes only. No modelUri/requested alias or successful HTTP status proves completion. */
export function parseRelayResponse(payload: unknown, requestId?: string | null): MeasuredResponse {
  const top = object(payload) ?? {}
  const wrapped = object(top.result)
  const native = wrapped ?? top
  const alternatives = Array.isArray(native.alternatives) ? native.alternatives : null
  const normalized = typeof top.text === "string"
  const mixed = normalized && (wrapped !== null || alternatives !== null) || wrapped !== null && Array.isArray(top.alternatives)
  let response = normalized ? top.text as string : ""
  let model: unknown, status: unknown, inputTokens: number | undefined, outputTokens: number | undefined
  if (alternatives !== null && !normalized && !mixed && alternatives.length === 1) {
    const alternative = object(alternatives[0]) ?? {}, message = object(alternative.message) ?? {}
    if (message.role === "assistant") {
      response = typeof message.text === "string" && message.toolCallList === undefined && message.toolResultList === undefined ? message.text : ""
      model = native.modelVersion
      status = alternative.status
      const usage = object(native.usage) ?? {}
      inputTokens = tokenCount(usage.inputTextTokens)
      outputTokens = tokenCount(usage.completionTokens)
    }
  } else if (normalized && !mixed) {
    model = top.modelVersion
    status = top.status
    const usage = object(top.usage) ?? {}
    inputTokens = tokenCount(usage.prompt_tokens)
    outputTokens = tokenCount(usage.completion_tokens)
  }
  // Ambiguous/malformed envelopes keep diagnostic text without a fabricated terminal state.
  if (mixed) { model = undefined; status = undefined; inputTokens = undefined; outputTokens = undefined }
  const metadata=responseMetadata({ dialect: "yandex", model: text(model), id: text(requestId), finishReason: text(status), inputTokens, outputTokens })
  if(status==="ALTERNATIVE_STATUS_TOOL_CALLS"){metadata.completionStatus="tool_call";metadata.truncated=false}
  return { response, metadata }
}
