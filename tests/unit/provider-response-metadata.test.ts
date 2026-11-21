import { afterEach, expect, it, vi } from "vitest"
const api=vi.hoisted(()=>({openai:vi.fn(),claude:vi.fn(),gemini:vi.fn()}))
vi.mock("openai",()=>({default:class {chat={completions:{create:api.openai}}}}))
vi.mock("@anthropic-ai/sdk",()=>({default:class {messages={create:api.claude}}}))
vi.mock("@google/generative-ai",()=>({GoogleGenerativeAI:class {getGenerativeModel(){return{generateContent:api.gemini}}}}))
import { openaiClient } from "@/lib/ai-clients/openai"
import { anthropicClient } from "@/lib/ai-clients/anthropic"
import { geminiClient } from "@/lib/ai-clients/gemini"
import { perplexityClient } from "@/lib/ai-clients/perplexity"
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.clearAllMocks()})
it("captures OpenAI request/response IDs and explicit refusal/truncation",async()=>{
 api.openai.mockResolvedValue({model:"actual-model",id:"response",_request_id:"request",choices:[{message:{content:"partial",refusal:null},finish_reason:"length"}],usage:{prompt_tokens:12,completion_tokens:8}})
 const r=await openaiClient.queryMeasured!("q")
 expect(r.metadata).toMatchObject({resolvedModel:"actual-model",requestId:"request",responseId:"response",truncated:true,refusal:false,inputTokens:12})
 expect(await openaiClient.query("q")).toBe("partial")
})
it("keeps all Claude text blocks and unknown refusal",async()=>{
 api.claude.mockResolvedValue({model:"claude-actual",id:"message",stop_reason:"end_turn",usage:{input_tokens:2,output_tokens:3},content:[{type:"text",text:"one"},{type:"text",text:"two"}]})
 const r=await anthropicClient.queryMeasured!("q")
 expect(r.response).toBe("one\ntwo");expect(r.metadata).toMatchObject({truncated:false,refusal:null,responseId:"message"})
})
it("does not invent a resolved Gemini model",async()=>{
 api.gemini.mockResolvedValue({response:{text:()=>"text",candidates:[{finishReason:"MAX_TOKENS"}],usageMetadata:{promptTokenCount:3,candidatesTokenCount:4}}})
 const r=await geminiClient.queryMeasured!("q")
 expect(r.metadata).toMatchObject({resolvedModel:null,truncated:true,outputTokens:4})
})
it("preserves empty Perplexity citations and separates response ID from request ID",async()=>{
 vi.stubEnv("PERPLEXITY_API_KEY","test")
 vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify({model:"sonar-actual",id:"response",citations:[],choices:[{message:{content:"text"},finish_reason:"stop"}]}))))
 const r=await perplexityClient.queryMeasured!("q")
 expect(r.citations).toEqual([]);expect(r.metadata).toMatchObject({requestId:null,responseId:"response",truncated:false})
})
it("reads metadata from both remaining OpenAI-compatible adapters",async()=>{
 const {deepseekClient}=await import("@/lib/ai-clients/deepseek")
 const {grokClient}=await import("@/lib/ai-clients/grok")
 api.openai.mockResolvedValue({model:"actual",choices:[{message:{content:"text"},finish_reason:"stop"}]})
 for(const client of [deepseekClient,grokClient])expect((await client.queryMeasured!("q")).metadata).toMatchObject({resolvedModel:"actual",completionStatus:"normal"})
})
it("does not invent metadata for a text-only Yandex relay",async()=>{
 const {yandexgptClient}=await import("@/lib/ai-clients/yandexgpt")
 const {alisaClient}=await import("@/lib/ai-clients/alisa")
 vi.stubEnv("YANDEX_RELAY_URL","https://relay.test");vi.stubEnv("YANDEX_RELAY_SECRET","test")
 vi.stubGlobal("fetch",vi.fn().mockImplementation(()=>Promise.resolve(new Response(JSON.stringify({text:"text"})))))
 for(const client of [yandexgptClient,alisaClient]){
  const r=await client.queryMeasured!("q")
  expect(r.response).toBe("text");expect(r.metadata).toMatchObject({completionStatus:"unknown",resolvedModel:null,truncated:null})
 }
})
it("captures GigaChat finish reason without treating blacklist as a complete normal reply",async()=>{
 const {gigachatClient}=await import("@/lib/ai-clients/gigachat")
 vi.stubEnv("GIGACHAT_CLIENT_ID","test");vi.stubEnv("GIGACHAT_CLIENT_SECRET","test")
 vi.stubGlobal("fetch",vi.fn().mockImplementation((url:string)=>Promise.resolve(new Response(JSON.stringify(url.includes("oauth")?{access_token:"test",expires_at:Date.now()+100000}:{model:"GigaChat-actual",id:"r",choices:[{message:{content:"restricted"},finish_reason:"blacklist"}]})))))
 expect((await gigachatClient.queryMeasured!("q")).metadata).toMatchObject({completionStatus:"filtered",resolvedModel:"GigaChat-actual"})
})
it("all nine configured adapters implement the structured interface",async()=>{
 const {AI_CLIENTS}=await import("@/lib/ai-clients")
 expect(Object.keys(AI_CLIENTS)).toHaveLength(9)
 expect(Object.values(AI_CLIENTS).every(c=>typeof c.queryMeasured==="function")).toBe(true)
})
it("uses the same max-token limit in the request and the passport registry",async()=>{
 const {MEASUREMENT_CONFIG}=await import("@/lib/ai-clients/measurement-config")
 api.openai.mockResolvedValue({choices:[{message:{content:"text"},finish_reason:"stop"}]})
 await openaiClient.queryMeasured!("q")
 expect(api.openai.mock.calls[0][0].max_tokens).toBe(MEASUREMENT_CONFIG.CHATGPT.maxOutputTokens)
})
it("keeps safety metadata when Gemini text access is blocked",async()=>{
 api.gemini.mockResolvedValue({response:{text:()=>{throw new Error("blocked")},promptFeedback:{blockReason:"SAFETY"}}})
 const r=await geminiClient.queryMeasured!("q")
 expect(r.response).toBe("");expect(r.metadata).toMatchObject({completionStatus:"filtered",filterReason:"SAFETY"})
})
it("preserves OpenAI's explicit refusal text without treating it as a recommendation",async()=>{
 api.openai.mockResolvedValue({choices:[{message:{content:null,refusal:"Cannot answer"},finish_reason:"stop"}]})
 const r=await openaiClient.queryMeasured!("q")
 expect(r.response).toBe("Cannot answer");expect(r.metadata.completionStatus).toBe("refusal")
})

it("keeps the actual Gemini modelVersion and responseId supplied by the provider",async()=>{
 api.gemini.mockResolvedValue({response:{text:()=>"text",modelVersion:"gemini-actual-version",responseId:"google-response",candidates:[{finishReason:"STOP"}]}})
 const r=await geminiClient.queryMeasured!("q")
 expect(r.metadata).toMatchObject({resolvedModel:"gemini-actual-version",responseId:"google-response",requestId:null,completionStatus:"normal"})
})
it.each([null,42," "])("does not replace an invalid Gemini model identifier (%s) with the requested alias",async(modelVersion)=>{
 api.gemini.mockResolvedValue({response:{text:()=>"text",modelVersion,responseId:12,candidates:[{finishReason:"STOP"}]}})
 expect((await geminiClient.queryMeasured!("q")).metadata).toMatchObject({resolvedModel:null,responseId:null,completionStatus:"normal"})
})
