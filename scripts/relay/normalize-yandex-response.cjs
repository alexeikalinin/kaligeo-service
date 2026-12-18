/** Backward-compatible relay envelope. Only upstream observations become metadata. */
function normalizeYandexRelayResponse(payload) {
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value) ? value : null
  const text = value => typeof value === "string" && value.trim() ? value : null
  const count = value => {
    if (typeof value !== "number" && typeof value !== "string") return null
    if (typeof value === "string" && !/^\d+$/.test(value)) return null
    const number = Number(value)
    return Number.isSafeInteger(number) && number >= 0 ? value : null
  }
  const top = object(payload)
  const wrapped = object(top?.result)
  // Conflicting envelopes cannot establish which completion was returned.
  const native = top && !Object.hasOwn(top, "text") && !(wrapped && Object.hasOwn(top, "alternatives")) ? wrapped ?? top : null
  const alternatives = Array.isArray(native?.alternatives) ? native.alternatives : []
  const alternative = alternatives.length === 1 ? object(alternatives[0]) : null
  const message = object(alternative?.message)
  const assistant = message?.role === "assistant"
  const plainText = assistant && typeof message.text === "string" && !Object.hasOwn(message, "toolCallList") && !Object.hasOwn(message, "toolResultList")
  const usage = object(native?.usage)
  return {
    text: plainText ? message.text : "",
    modelVersion: text(native?.modelVersion),
    status: assistant ? text(alternative?.status) : null,
    usage: {
      prompt_tokens: count(usage?.inputTextTokens),
      completion_tokens: count(usage?.completionTokens),
    },
  }
}

module.exports = { normalizeYandexRelayResponse }
