import { afterEach, expect, it, vi } from "vitest"
import { createSearchClient, parseSearchResponse } from "@/lib/ai-clients/openai-search"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import { AI_CLIENTS } from "@/lib/ai-clients"
const call = {type:"web_search_call",id:"search1",status:"completed",action:{type:"search",queries:["shops"],sources:[{type:"url",url:"https://consulted.test"}]}}
const message = {type:"message",id:"msg",status:"completed",role:"assistant",content:[{type:"output_text",text:"Brand https://text.test",annotations:[{type:"url_citation",url:"https://cited.test/a",title:"Page",start_index:0,end_index:5}]}]}
const payload = () => ({id:"resp",model:"actual-model",status:"completed",output:[call,message],usage:{input_tokens:20,output_tokens:40}})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
it("separates native annotations from consulted sources and records actual response metadata",()=>{
 const r=parseSearchResponse(payload(),"request")
 expect(r.citations).toEqual(["https://cited.test/a"])
 expect(r.citations).not.toContain("https://consulted.test")
 expect(r.citations).not.toContain("https://text.test")
 expect(r.searchExecution).toMatchObject({status:"completed",calls:[{queries:["shops"],sources:["https://consulted.test"]}],citations:[{startIndex:0,endIndex:5,messageId:"msg",partIndex:0}],actualLocation:null,actualLocale:null})
 expect(r.metadata).toMatchObject({resolvedModel:"actual-model",requestId:"request",responseId:"resp",completionStatus:"normal",truncated:false,inputTokens:20,outputTokens:40})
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
 expect(Object.keys(AI_CLIENTS)).toHaveLength(9)
 expect(AI_CLIENTS).not.toHaveProperty("OPENAI_SEARCH_BY_RU")
})
