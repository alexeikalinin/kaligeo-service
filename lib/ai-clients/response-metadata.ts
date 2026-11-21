import type { CompletionStatus, ResponseMetadata } from "./types"
const text = (v: unknown): string | null => typeof v === "string" && v.trim() ? v : null
const tokens = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null
export type MetadataDialect = "openai" | "anthropic" | "gemini" | "yandex" | "gigachat" | "openai-responses"
const reasons:Record<MetadataDialect,Partial<Record<CompletionStatus,string[]>>>={
 "openai-responses":{normal:["completed"],truncated:["incomplete:max_output_tokens"],filtered:["incomplete:content_filter"]},
 openai:{normal:["stop"],truncated:["length"],filtered:["content_filter"],tool_call:["tool_calls","function_call"]},
 anthropic:{normal:["end_turn"],truncated:["max_tokens","model_context_window_exceeded"],refusal:["refusal"],tool_call:["tool_use","pause_turn"]},
 gemini:{normal:["STOP"],truncated:["MAX_TOKENS"],filtered:["SAFETY","RECITATION","BLOCKLIST","PROHIBITED_CONTENT","SPII","IMAGE_SAFETY"],tool_call:["UNEXPECTED_TOOL_CALL"]},
 yandex:{normal:["ALTERNATIVE_FINAL","ALTERNATIVE_STATUS_FINAL"],truncated:["ALTERNATIVE_TRUNCATED","ALTERNATIVE_STATUS_TRUNCATED_FINAL"],filtered:["ALTERNATIVE_CONTENT_FILTER","ALTERNATIVE_STATUS_CONTENT_FILTER"]},
 gigachat:{normal:["stop"],truncated:["length"],filtered:["blacklist"],tool_call:["function_call"]},
}
/** Only provider-specific terminal values establish completeness. Missing/new values stay unknown. */
export function responseMetadata(data: {dialect?:MetadataDialect;model?:unknown;id?:unknown;responseId?:unknown;finishReason?:unknown;refusal?:unknown;blockReason?:unknown;inputTokens?:unknown;outputTokens?:unknown}): ResponseMetadata {
 const finishReason=text(data.finishReason)
 // Dialect inference is compatibility for old internal callers, not for relay payloads.
 const dialect=data.dialect??(finishReason==="STOP"||finishReason==="MAX_TOKENS"?"gemini":finishReason==="end_turn"||finishReason==="max_tokens"?"anthropic":"openai")
 let completionStatus:CompletionStatus="unknown"
 for(const [status,values] of Object.entries(reasons[dialect]))if(finishReason&&values?.includes(finishReason))completionStatus=status as CompletionStatus
 if(text(data.blockReason))completionStatus="filtered"
 if(data.refusal===true)completionStatus="refusal"
 return {resolvedModel:text(data.model),requestId:text(data.id),responseId:text(data.responseId),finishReason,completionStatus,filterReason:text(data.blockReason),
  truncated:finishReason&&reasons[dialect].truncated?.includes(finishReason)?true:completionStatus==="unknown"?null:false,
  refusal:completionStatus==="refusal"?true:typeof data.refusal==="boolean"?data.refusal:null,
  inputTokens:tokens(data.inputTokens),outputTokens:tokens(data.outputTokens)}
}
export function responseEligibility(metadata:ResponseMetadata|undefined,response:string){
 const status=metadata?.completionStatus??"unknown"
 return {status,mention:!!response.trim()&&metadata?.truncated!==true&&(status==="normal"||status==="refusal"),
  citation:!!response.trim()&&status==="normal",recommendation:!!response.trim()&&status==="normal"}
}
