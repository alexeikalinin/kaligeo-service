import { PLATFORM_NAMES } from "../report/platform-labels"
import { responseMetadata } from "./response-metadata"
import { MEASUREMENT_CONFIG } from "./measurement-config"
import { captureAiUsage } from "../analysis/ai-meter"
import type { AIClient,QueryOptions } from "./types"
import { AUDIT_SYSTEM_PROMPT } from "./types"

async function callPerplexityAPI(prompt: string, systemPrompt: string,options?:QueryOptions) {
  if (!process.env.PERPLEXITY_API_KEY) {
    throw new Error("Perplexity API key not configured")
  }
  const response = await fetch("https://api.perplexity.ai/chat/completions", {
    method: "POST",
    signal:options?.signal,
    headers: {
      Authorization: `Bearer ${process.env.PERPLEXITY_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MEASUREMENT_CONFIG.PERPLEXITY.model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: prompt },
      ],
      max_tokens: MEASUREMENT_CONFIG.PERPLEXITY.maxOutputTokens,
    }),
  })
  if (!response.ok) throw new Error(`Perplexity error: ${response.status}`)
  const data=await response.json()
  captureAiUsage({inputTokens:data.usage?.prompt_tokens,outputTokens:data.usage?.completion_tokens})
  return data
}

export const perplexityClient: AIClient = {
  async queryMeasured(prompt, systemPrompt = AUDIT_SYSTEM_PROMPT, options) {
    const data = await callPerplexityAPI(prompt, systemPrompt, options)
    return { response: data.choices?.[0]?.message?.content ?? "",
      citations: Array.isArray(data.citations) ? data.citations : undefined,
      metadata: responseMetadata({dialect:"openai",model:data.model,responseId:data.id,finishReason:data.choices?.[0]?.finish_reason,inputTokens:data.usage?.prompt_tokens,outputTokens:data.usage?.completion_tokens}) }
  },
  name: PLATFORM_NAMES.PERPLEXITY,
  isConfigured: () => !!process.env.PERPLEXITY_API_KEY,

  async query(prompt, systemPrompt = AUDIT_SYSTEM_PROMPT, options) {
    const data = await callPerplexityAPI(prompt, systemPrompt,options)
    return data.choices?.[0]?.message?.content ?? ""
  },

  /** Perplexity возвращает структурированные citations[] — реальные URL-источники, использованные при генерации ответа */
  async queryWithSources(prompt, systemPrompt = AUDIT_SYSTEM_PROMPT, options) {
    const data = await callPerplexityAPI(prompt, systemPrompt,options)
    const response: string = data.choices?.[0]?.message?.content ?? ""
    // Perplexity API возвращает citations на верхнем уровне ответа
    const citations: string[] = Array.isArray(data.citations) ? data.citations : []
    return { response, citations }
  },
}
