import { PLATFORM_NAMES } from "../report/platform-labels"
import { responseMetadata } from "./response-metadata"
import { MEASUREMENT_CONFIG } from "./measurement-config"
import { captureAiUsage } from "../analysis/ai-meter"
import OpenAI from "openai"
import type { AIClient, MeasuredResponse, QueryOptions } from "./types"
import { AUDIT_SYSTEM_PROMPT } from "./types"

async function measured(prompt: string, systemPrompt = AUDIT_SYSTEM_PROMPT, options?: QueryOptions): Promise<MeasuredResponse> {
    const client = new OpenAI({ maxRetries:0, apiKey: process.env.OPENAI_API_KEY })
    const response = await client.chat.completions.create({
      model: MEASUREMENT_CONFIG.CHATGPT.model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: prompt },
      ],
      max_tokens: MEASUREMENT_CONFIG.CHATGPT.maxOutputTokens,
    },{signal:options?.signal})
    captureAiUsage({inputTokens:response.usage?.prompt_tokens,outputTokens:response.usage?.completion_tokens})
    return {response:response.choices[0]?.message?.content ?? response.choices[0]?.message?.refusal ?? "",metadata:responseMetadata({dialect:"openai",model:response.model,id:response._request_id,responseId:response.id,finishReason:response.choices[0]?.finish_reason,refusal:response.choices[0]?.message?.refusal===undefined?undefined:!!response.choices[0]?.message?.refusal,inputTokens:response.usage?.prompt_tokens,outputTokens:response.usage?.completion_tokens})}
}
export const openaiClient: AIClient = {
  name: PLATFORM_NAMES.CHATGPT, isConfigured: () => !!process.env.OPENAI_API_KEY,
  queryMeasured: measured,
  async query(prompt, systemPrompt, options) { return (await measured(prompt, systemPrompt, options)).response },
}
