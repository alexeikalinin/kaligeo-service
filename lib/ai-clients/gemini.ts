import { PLATFORM_NAMES } from "../report/platform-labels"
import { responseMetadata } from "./response-metadata"
import { MEASUREMENT_CONFIG } from "./measurement-config"
import { captureAiUsage } from "../analysis/ai-meter"
import { GoogleGenerativeAI } from "@google/generative-ai"
import type { AIClient, MeasuredResponse, QueryOptions } from "./types"
import { AUDIT_SYSTEM_PROMPT } from "./types"

async function measured(prompt: string, systemPrompt = AUDIT_SYSTEM_PROMPT, options?: QueryOptions): Promise<MeasuredResponse> {
    const genAI = new GoogleGenerativeAI(process.env.GOOGLE_AI_API_KEY ?? "")
    const model = genAI.getGenerativeModel({
      model: MEASUREMENT_CONFIG.GEMINI.model,
      systemInstruction: systemPrompt,
      generationConfig:{maxOutputTokens:MEASUREMENT_CONFIG.GEMINI.maxOutputTokens},
    })
    const result = await model.generateContent(prompt,{signal:options?.signal})
    captureAiUsage({inputTokens:result.response.usageMetadata?.promptTokenCount,outputTokens:result.response.usageMetadata?.totalTokenCount!==undefined&&result.response.usageMetadata?.promptTokenCount!==undefined?result.response.usageMetadata.totalTokenCount-result.response.usageMetadata.promptTokenCount:undefined})
    let response=""
    try{response=result.response.text()}catch{/* SDK blocks text access for safety; retain diagnostic metadata. */}
    // This installed SDK preserves raw REST fields but its older typings omit these documented fields.
    const provenance=result.response as typeof result.response & {modelVersion?:unknown;responseId?:unknown}
    return {response,metadata:responseMetadata({dialect:"gemini",model:provenance.modelVersion,responseId:provenance.responseId,blockReason:result.response.promptFeedback?.blockReason,finishReason:result.response.candidates?.[0]?.finishReason,inputTokens:result.response.usageMetadata?.promptTokenCount,outputTokens:result.response.usageMetadata?.candidatesTokenCount})}
}
export const geminiClient: AIClient = {
  name: PLATFORM_NAMES.GEMINI, isConfigured: () => !!process.env.GOOGLE_AI_API_KEY,
  queryMeasured: measured,
  async query(prompt, systemPrompt, options) { return (await measured(prompt, systemPrompt, options)).response },
}
