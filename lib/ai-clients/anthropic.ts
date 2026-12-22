import {asBackup,providerUnavailable} from "../analysis/provider-fallback"
import { PLATFORM_NAMES } from "../report/platform-labels"
import { responseMetadata } from "./response-metadata"
import { MEASUREMENT_CONFIG } from "./measurement-config"
import {openaiClient} from "./openai"
import { meteredAiCall, captureAiUsage } from "../analysis/ai-meter"
import Anthropic from "@anthropic-ai/sdk"
import type { AIClient, MeasuredResponse, QueryOptions } from "./types"
import { AUDIT_SYSTEM_PROMPT } from "./types"

async function measured(prompt: string, systemPrompt = AUDIT_SYSTEM_PROMPT, options?: QueryOptions, outputLimit:number=MEASUREMENT_CONFIG.CLAUDE.maxOutputTokens,model:string=MEASUREMENT_CONFIG.CLAUDE.model): Promise<MeasuredResponse> {
    const client = new Anthropic({ maxRetries:0, apiKey: process.env.ANTHROPIC_API_KEY })
    const response = await client.messages.create({
      model,
      max_tokens: outputLimit,
      system: systemPrompt,
      messages: [{ role: "user", content: prompt }],
    },{signal:options?.signal})
    captureAiUsage({inputTokens:response.usage.input_tokens,outputTokens:response.usage.output_tokens})
    return {response:response.content.filter(b=>b.type==="text").map(b=>b.text).join("\n"),metadata:responseMetadata({dialect:"anthropic",model:response.model,id:response._request_id,responseId:response.id,finishReason:response.stop_reason,inputTokens:response.usage.input_tokens,outputTokens:response.usage.output_tokens})}
}
let retryEditorialAfter=0
export async function generateEditorialResponse(prompt:string,system:string,options:QueryOptions){
  const openai=()=>meteredAiCall("CHATGPT",MEASUREMENT_CONFIG.CHATGPT.model,0.12,()=>openaiClient.queryMeasured!(prompt,system,options))
  const claude=()=>meteredAiCall("CLAUDE","claude-sonnet-4-6",0.15,async()=>{
    try{return await measured(prompt,system,options,2200,"claude-sonnet-4-6")}
    catch(error){
      if(error instanceof Error&&/credit balance is too low/i.test(error.message)){
        captureAiUsage({estimatedUsd:0})
        retryEditorialAfter=Date.now()+5*60000
      }
      throw error
    }
  })
  const preferClaude=process.env.EDITORIAL_PRIMARY==="claude"
  const canClaude=!!process.env.ANTHROPIC_API_KEY&&Date.now()>=retryEditorialAfter
  const canOpenAI=openaiClient.isConfigured()
  if(!canClaude&&!canOpenAI)throw Error("Редактор временно недоступен")
  const source=preferClaude?"claude-sonnet-4-6":MEASUREMENT_CONFIG.CHATGPT.model
  const alternate=()=>asBackup(source,preferClaude?openai:claude)
  if(preferClaude?!canClaude:!canOpenAI)return alternate()
  try{return await (preferClaude?claude():openai())}
  catch(error){
    if(options.signal?.aborted||!providerUnavailable(error)||(preferClaude?!canOpenAI:!canClaude))throw error
    return alternate()
  }
}
export const anthropicClient: AIClient = {
  name: PLATFORM_NAMES.CLAUDE, isConfigured: () => !!process.env.ANTHROPIC_API_KEY,
  queryMeasured: measured,
  async query(prompt, systemPrompt, options) { return (await measured(prompt, systemPrompt, options)).response },
}
