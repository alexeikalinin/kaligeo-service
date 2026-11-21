import { afterEach, expect, it, vi } from "vitest"
import { parseRelayResponse } from "@/lib/ai-clients/relay-metadata"
import { responseEligibility } from "@/lib/ai-clients/response-metadata"
import { yandexgptClient } from "@/lib/ai-clients/yandexgpt"
import { alisaClient } from "@/lib/ai-clients/alisa"
const native=(status="ALTERNATIVE_STATUS_FINAL")=>({alternatives:[{message:{role:"assistant",text:"Brand"},status}],modelVersion:"provider-version-42",usage:{inputTextTokens:"12",completionTokens:"7",totalTokens:"19"}})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
it.each([false,true])("preserves native provider metadata with wrapped=%s",wrapped=>{
 const r=parseRelayResponse(wrapped?{result:native()}:native(),"request-42")
 expect(r.response).toBe("Brand")
 expect(r.metadata).toMatchObject({resolvedModel:"provider-version-42",finishReason:"ALTERNATIVE_STATUS_FINAL",completionStatus:"normal",truncated:false,inputTokens:12,outputTokens:7,requestId:"request-42",responseId:null})
 expect(responseEligibility(r.metadata,r.response).mention).toBe(true)
})
it("keeps normalized relay fields compatible, including numeric counters",()=>{
 const r=parseRelayResponse({text:"Brand",modelVersion:"version",status:"ALTERNATIVE_FINAL",usage:{prompt_tokens:1,completion_tokens:2}})
 expect(r.metadata).toMatchObject({completionStatus:"normal",resolvedModel:"version",inputTokens:1,outputTokens:2})
})
it.each(["ALTERNATIVE_STATUS_TRUNCATED_FINAL","ALTERNATIVE_STATUS_CONTENT_FILTER","ALTERNATIVE_STATUS_PARTIAL","NEW_STATUS","ALTERNATIVE_STATUS_TOOL_CALLS"])("does not accept %s as a complete ordinary answer",status=>{
 const r=parseRelayResponse(native(status))
 expect(responseEligibility(r.metadata,r.response).mention).toBe(false)
 expect(r.metadata.finishReason).toBe(status)
})
it("does not invent metadata from text, requested model URI, or transport success",()=>{
 const r=parseRelayResponse({text:"Brand",modelUri:"gpt://folder/yandexgpt/latest",model:"requested-alias",ok:true})
 expect(r.response).toBe("Brand")
 expect(r.metadata).toMatchObject({completionStatus:"unknown",truncated:null,resolvedModel:null,inputTokens:null,outputTokens:null})
})
it.each([null,true,"", "2.5", "-1", "NaN", "9007199254740992"])("keeps malformed native counters unknown (%s)",value=>{
 const data=native();Object.assign(data.usage,{inputTextTokens:value,completionTokens:value})
 expect(parseRelayResponse(data).metadata).toMatchObject({inputTokens:null,outputTokens:null})
})
it("rejects multiple alternatives, malformed roles and contradictory envelopes",()=>{
 const data=native()
 for(const payload of [{...data,alternatives:[...data.alternatives,...data.alternatives]},{...data,alternatives:[{...data.alternatives[0],message:{role:"user",text:"Brand"}}]},{text:"Brand",status:"ALTERNATIVE_FINAL",...data},{...data,result:native()}]){
  const r=parseRelayResponse(payload)
  expect(responseEligibility(r.metadata,r.response).mention).toBe(false)
  expect(r.metadata.resolvedModel).toBeNull()
 }
})
it("retains explicit tool status without counting tool content as answer text",()=>{
 const data=native("ALTERNATIVE_STATUS_TOOL_CALLS")
 Object.assign(data.alternatives[0].message,{toolCallList:{toolCalls:[{functionCall:{name:"tool"}}]}})
 const r=parseRelayResponse(data)
 expect(r.response).toBe("");expect(r.metadata.completionStatus).toBe("tool_call")
})
it("both adapters preserve AbortSignal and forward actual native metadata through their structured and legacy methods",async()=>{
 vi.stubEnv("YANDEX_RELAY_URL","https://relay.test");vi.stubEnv("YANDEX_RELAY_SECRET","test-secret")
 const fetch=vi.fn(async()=>new Response(JSON.stringify({result:native()}),{headers:{"x-request-id":"req"}}));vi.stubGlobal("fetch",fetch)
 const signal=new AbortController().signal
 for(const client of [yandexgptClient,alisaClient]){
  const r=await client.queryMeasured!("q","system",{signal})
  expect(r.metadata.resolvedModel).toBe("provider-version-42")
  expect(await client.query("q","system",{signal})).toBe("Brand")
 }
 expect(fetch).toHaveBeenCalledTimes(4)
 for(const call of fetch.mock.calls as unknown as [string,RequestInit][]){expect(call[1].signal).toBe(signal);expect(JSON.parse(String(call[1].body))).toMatchObject({prompt:"q",systemPrompt:"system"})}
})
it("redacts upstream HTTP bodies and makes no implicit retry",async()=>{
 vi.stubEnv("YANDEX_RELAY_URL","https://relay.test");vi.stubEnv("YANDEX_RELAY_SECRET","test-secret")
 const fetch=vi.fn(async()=>new Response("private upstream secret",{status:502}));vi.stubGlobal("fetch",fetch)
 for(const client of [yandexgptClient,alisaClient]){
  let message="";try{await client.queryMeasured!("q")}catch(e){message=String(e)}
  expect(message).toContain("HTTP 502");expect(message).not.toContain("private upstream secret")
 }
 expect(fetch).toHaveBeenCalledTimes(2)
})
