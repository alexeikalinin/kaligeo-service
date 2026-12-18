import { afterEach, expect, it, vi } from "vitest"
import { createSearchClient, parseSearchResponse } from "@/lib/ai-clients/openai-search"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import { AI_CLIENTS } from "@/lib/ai-clients"
const call = {type:"web_search_call",id:"search1",status:"completed",action:{type:"search",queries:["shops"],sources:[{type:"url",url:"https://consulted.test"}]}}
const message = {type:"message",id:"msg",status:"completed",role:"assistant",content:[{type:"output_text",text:"Brand https://text.test",annotations:[{type:"url_citation",url:"https://cited.test/a",title:"Page",start_index:0,end_index:5}]}]}
const payload = () => ({id:"resp",model:"actual-model",status:"completed",output:[call,message],usage:{input_tokens:20,output_tokens:40}})
const billedPayload=()=>({...payload(),service_tier:"default",prompt_cache_retention:"24h",usage:{input_tokens:350,output_tokens:50,total_tokens:400,input_tokens_details:{cached_tokens:100,cache_write_tokens:50,cache_write_tokens_details:{ttl_30m_tokens:20,ttl_12h_tokens:30}},output_tokens_details:{reasoning_tokens:10}}})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
it("separates native annotations from consulted sources and records actual response metadata",()=>{
 const r=parseSearchResponse(payload(),"request")
 expect(r.citations).toEqual(["https://cited.test/a"])
 expect(r.citations).not.toContain("https://consulted.test")
 expect(r.citations).not.toContain("https://text.test")
 expect(r.searchExecution).toMatchObject({status:"completed",calls:[{queries:["shops"],sources:["https://consulted.test"]}],citations:[{startIndex:0,endIndex:5,messageId:"msg",partIndex:0}],actualLocation:null,actualLocale:null})
 expect(r.metadata).toMatchObject({resolvedModel:"actual-model",requestId:"request",responseId:"resp",completionStatus:"normal",truncated:false,inputTokens:20,outputTokens:40})
})
it("preserves observed billing breakdown without adding cached/write/reasoning tokens twice",()=>{
 const result=parseSearchResponse(billedPayload())
 expect(result.searchExecution?.billingEvidence).toEqual({version:"openai-billing-evidence-v1",status:"reported",serviceTier:"default",promptCacheRetention:"24h",inputTokens:350,outputTokens:50,totalTokens:400,cachedInputTokens:100,cacheWriteInputTokens:50,cacheWriteTokensDetails:{ttl30mTokens:20,ttl12hTokens:30},ordinaryInputTokens:200,reasoningOutputTokens:10,reasons:[]})
 expect(result.metadata).toMatchObject({inputTokens:350,outputTokens:50,completionStatus:"normal"})
})
it("keeps missing usage unknown, distinct from an explicitly reported zero",()=>{
 const missing=parseSearchResponse({}).searchExecution?.billingEvidence
 expect(missing).toMatchObject({status:"unknown",serviceTier:null,promptCacheRetention:null,inputTokens:null,outputTokens:null,cachedInputTokens:null,cacheWriteInputTokens:null,cacheWriteTokensDetails:{ttl30mTokens:null,ttl12hTokens:null},ordinaryInputTokens:null,reasoningOutputTokens:null})
 expect(missing?.reasons).toContain("missing-cached-input-tokens")
 const zero=billedPayload();zero.usage={input_tokens:0,output_tokens:0,total_tokens:0,input_tokens_details:{cached_tokens:0,cache_write_tokens:0,cache_write_tokens_details:{ttl_30m_tokens:0,ttl_12h_tokens:0}},output_tokens_details:{reasoning_tokens:0}}
 expect(parseSearchResponse(zero).searchExecution?.billingEvidence).toMatchObject({status:"reported",ordinaryInputTokens:0,cachedInputTokens:0,outputTokens:0,reasons:[]})
 expect(parseSearchResponse(payload()).searchExecution?.billingEvidence?.ordinaryInputTokens).toBeNull()
})
it.each([
 {change:(p:ReturnType<typeof billedPayload>)=>{p.usage.input_tokens_details.cached_tokens=351},reason:"inconsistent-input-breakdown"},
 {change:(p:ReturnType<typeof billedPayload>)=>{p.usage.input_tokens_details.cache_write_tokens=251},reason:"inconsistent-input-breakdown"},
 {change:(p:ReturnType<typeof billedPayload>)=>{p.usage.input_tokens_details.cache_write_tokens_details.ttl_12h_tokens=31},reason:"inconsistent-cache-write-breakdown"},
 {change:(p:ReturnType<typeof billedPayload>)=>{p.usage.total_tokens=399},reason:"inconsistent-total-tokens"},
 {change:(p:ReturnType<typeof billedPayload>)=>{p.usage.output_tokens_details.reasoning_tokens=51},reason:"inconsistent-reasoning-tokens"},
])("retains observed counters but marks inconsistent billing evidence unknown: $reason",({change,reason})=>{
 const data=billedPayload();change(data)
 const evidence=parseSearchResponse(data).searchExecution?.billingEvidence
 expect(evidence).toMatchObject({status:"unknown",ordinaryInputTokens:null})
 expect(evidence?.reasons).toContain(reason)
 expect(evidence?.inputTokens).toBe(350)
})
it.each([-1,1.5,Infinity,NaN,Number.MAX_SAFE_INTEGER+1,"100"])("rejects unsafe cached token counts %s without treating them as zero",value=>{
 const data=billedPayload()
 const result=parseSearchResponse({...data,usage:{...data.usage,input_tokens_details:{...data.usage.input_tokens_details,cached_tokens:value}}})
 expect(result.searchExecution?.billingEvidence).toMatchObject({status:"unknown",cachedInputTokens:null,ordinaryInputTokens:null})
 expect(result.searchExecution?.billingEvidence?.reasons).toContain("invalid-cached-input-tokens")
})
it.each([[],[{...call,status:"failed"}],[{...call,status:"searching"}],[{...call,action:{type:"open_page",url:"https://site.test"}}]].map(calls=>({calls})))("requires an actually completed search action ($calls)",({calls})=>{
 const r=parseSearchResponse({...payload(),output:[...calls,message]})
 expect(r.searchExecution?.status).not.toBe("completed")
})
it("retains incomplete responses as truncated diagnostics rather than complete measurements",()=>{
 const r=parseSearchResponse({...payload(),status:"incomplete",incomplete_details:{reason:"max_output_tokens"}})
 expect(r.metadata).toMatchObject({completionStatus:"truncated",truncated:true})
 expect(parseSearchResponse({...payload(),status:"incomplete",incomplete_details:{reason:"content_filter"}}).metadata.completionStatus).toBe("filtered")
 expect(parseSearchResponse({...payload(),status:"new_status"}).metadata.completionStatus).toBe("unknown")
})
it("does not confuse missing annotations with a confirmed empty citation list",()=>{
 const without={...message,content:[{type:"output_text",text:"Brand"}]}
 expect(parseSearchResponse({...payload(),output:[call,without]}).citations).toBeUndefined()
 const empty={...message,content:[{type:"output_text",text:"Brand",annotations:[]}]}
 expect(parseSearchResponse({...payload(),output:[call,empty]}).citations).toEqual([])
})
it("preserves refusal and validates all message completion statuses",()=>{
 const refusal={...message,content:[{type:"refusal",refusal:"Cannot answer"}]}
 expect(parseSearchResponse({...payload(),output:[call,refusal]}).metadata.completionStatus).toBe("refusal")
 expect(parseSearchResponse({...payload(),output:[call,{...message,status:"incomplete"}]}).metadata.completionStatus).toBe("unknown")
 expect(parseSearchResponse({}).metadata.resolvedModel).toBeNull()
})
it("rejects invalid native URLs without turning missing evidence into zero citations",()=>{
 const invalid={...message,content:[{type:"output_text",text:"Brand",annotations:[{type:"url_citation",url:"javascript:bad",start_index:0,end_index:5}]}]}
 expect(parseSearchResponse({...payload(),output:[call,invalid]}).citations).toBeUndefined()
})
it("requests forced search, location, bounded tools, stateless session and abort without hidden retries",async()=>{
 vi.stubEnv("OPENAI_API_KEY","unit-test")
 const fetch=vi.fn().mockResolvedValue(new Response(JSON.stringify(payload()),{headers:{"x-request-id":"request"}}))
 vi.stubGlobal("fetch",fetch)
 const signal=new AbortController().signal
 const r=await createSearchClient("OPENAI_SEARCH_BY_RU").queryMeasured!("q",undefined,{signal})
 const request=fetch.mock.calls[0][1]
 const body=JSON.parse(request.body)
 expect(body).toMatchObject({model:"gpt-6.1-terra",tool_choice:"required",max_tool_calls:1,max_output_tokens:2048,reasoning:{effort:"low"},store:false,tools:[{type:"web_search",external_web_access:true,user_location:{country:"BY",city:"Minsk"}}]})
 expect(body.instructions).toContain("Answer in Russian")
 expect(body).toMatchObject({service_tier:"default",prompt_cache_options:{mode:"implicit",ttl:"30m"}})
 expect(body.include).toEqual(["web_search_call.action.sources"])
 expect(body).not.toHaveProperty("previous_response_id")
 expect(body).not.toHaveProperty("conversation")
 expect(request.signal).toBe(signal);expect(r.metadata.requestId).toBe("request")
 expect(fetch).toHaveBeenCalledTimes(1)
})
it("does not leak an upstream error body or retry a failed paid request",async()=>{
 vi.stubEnv("OPENAI_API_KEY","unit-test")
 const fetch=vi.fn().mockResolvedValue(new Response("private details",{status:429}));vi.stubGlobal("fetch",fetch)
 await expect(createSearchClient("OPENAI_SEARCH_BY_RU").queryMeasured!("q")).rejects.toThrow("HTTP 429")
 expect(fetch).toHaveBeenCalledTimes(1)
})
it("isolates search passports by region/language while leaving production default platforms unchanged",()=>{
 const by=createMeasurementPassport(["OPENAI_SEARCH_BY_RU"],["q"])
 const ru=createMeasurementPassport(["OPENAI_SEARCH_RU_RU"],["q"])
 const en=createMeasurementPassport(["OPENAI_SEARCH_US_EN"],["q"])
 expect(new Set([by.hash,ru.hash,en.hash]).size).toBe(3)
 expect(by.hash).not.toBe(createMeasurementPassport(["CHATGPT"],["q"]).hash)
 expect(by.surfaces[0]).toMatchObject({search:true,requestedLocale:"ru-BY",actualGeo:null,locale:null,session:"stateless"})
 expect(by.surfaces[0]).toMatchObject({serviceTier:"default",promptCacheOptions:{mode:"implicit",ttl:"30m"}})
 expect(Object.keys(AI_CLIENTS)).toHaveLength(9)
 expect(AI_CLIENTS).not.toHaveProperty("OPENAI_SEARCH_BY_RU")
})
