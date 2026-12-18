import { createRequire } from "node:module"
import { expect, it } from "vitest"
import { parseRelayResponse } from "@/lib/ai-clients/relay-metadata"
import { responseEligibility } from "@/lib/ai-clients/response-metadata"
import { patchArchivedRelaySource } from "@/scripts/relay/prepare-yandex-metadata-patch.mjs"

const { normalizeYandexRelayResponse } = createRequire(import.meta.url)("../../scripts/relay/normalize-yandex-response.cjs")
const native = (status = "ALTERNATIVE_STATUS_FINAL") => ({ alternatives: [{ message: { role: "assistant", text: "Ответ Виодент" }, status }], modelVersion: "actual-provider-version", usage: { inputTextTokens: "12", completionTokens: "34", totalTokens: "46" } })

it.each([false, true])("preserves legacy text and actual completion/model/usage from native envelopes (wrapped=%s)", wrapped => {
  const original = native(), result = normalizeYandexRelayResponse(wrapped ? { result: original } : original)
  expect(result.text).toBe(original.alternatives[0].message.text)
  expect(result).not.toHaveProperty("alternatives"); expect(result).not.toHaveProperty("result")
  const measured = parseRelayResponse(result, "upstream-request")
  expect(measured.metadata).toMatchObject({ completionStatus: "normal", truncated: false, resolvedModel: "actual-provider-version", inputTokens: 12, outputTokens: 34, requestId: "upstream-request" })
  expect(responseEligibility(measured.metadata, measured.response).mention).toBe(true)
})

it.each(["ALTERNATIVE_STATUS_PARTIAL", "ALTERNATIVE_STATUS_TRUNCATED_FINAL", "ALTERNATIVE_STATUS_CONTENT_FILTER", "ALTERNATIVE_STATUS_TOOL_CALLS", "NEW_UNKNOWN_STATUS"])("does not convert %s into a complete measurement", status => {
  const measured = parseRelayResponse(normalizeYandexRelayResponse(native(status)))
  expect(measured.metadata.finishReason).toBe(status)
  expect(responseEligibility(measured.metadata, measured.response).mention).toBe(false)
})

it("keeps missing fields unknown rather than substituting requested values", () => {
  const result = normalizeYandexRelayResponse({ alternatives: [{ message: { role: "assistant", text: "Ответ" } }], modelUri: "requested/latest" })
  expect(result).toEqual({ text: "Ответ", modelVersion: null, status: null, usage: { prompt_tokens: null, completion_tokens: null } })
  const measured = parseRelayResponse(result)
  expect(measured.metadata.completionStatus).toBe("unknown"); expect(measured.metadata.resolvedModel).toBeNull()
})

it("does not choose a first alternative, wrong-role text, tool text or conflicting envelope", () => {
  const first = native()
  const malformed = [
    { ...first, alternatives: [...first.alternatives, ...first.alternatives] },
    { ...first, alternatives: [{ ...first.alternatives[0], message: { role: "user", text: "Ответ" } }] },
    { ...first, alternatives: [{ ...first.alternatives[0], message: { role: "assistant", text: "Ответ", toolCallList: {} } }] },
    { ...first, alternatives: [{ ...first.alternatives[0], message: { role: "assistant", text: "Ответ", toolResultList: {} } }] },
    { result: first, alternatives: first.alternatives },
    { ...first, text: "Conflicting normalized text" }, null, [], "text",
  ]
  for (const payload of malformed) {
    const result = normalizeYandexRelayResponse(payload)
    expect(result.text).toBe("")
    const measured = parseRelayResponse(result)
    expect(responseEligibility(measured.metadata, measured.response).mention).toBe(false)
  }
})

it.each([null, true, "", "1.5", -1, 1.5, "9007199254740992", "bad"])("does not coerce invalid usage %s into zero", value => {
  const result = normalizeYandexRelayResponse({ ...native(), usage: { inputTextTokens: value, completionTokens: value } })
  expect(result.usage).toEqual({ prompt_tokens: null, completion_tokens: null })
})

it("preserves actual numeric zero and rejects an unreviewed deployment source", () => {
  expect(normalizeYandexRelayResponse({ ...native(), usage: { inputTextTokens: 0, completionTokens: "0" } }).usage).toEqual({ prompt_tokens: 0, completion_tokens: "0" })
  expect(() => patchArchivedRelaySource('res.end(JSON.stringify({text:"old"}))')).toThrow("differs from the reviewed archive")
})
