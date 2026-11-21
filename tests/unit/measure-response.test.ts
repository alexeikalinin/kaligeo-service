import { afterEach, beforeEach, expect, it, vi } from "vitest"
const mocks=vi.hoisted(()=>({query:vi.fn(),journal:vi.fn(),enabled:vi.fn()}))
vi.mock("@/lib/ai-clients",()=>({AI_CLIENTS:{CHATGPT:{queryMeasured:mocks.query}}}))
vi.mock("@/lib/analysis/measurement-journal",()=>({journalEnabled:mocks.enabled,obtainObservation:mocks.journal}))
vi.mock("@/lib/analysis/ai-meter",()=>({captureAiUsage:vi.fn(),meteredAiCall:(_p:unknown,_m:unknown,_b:unknown,work:()=>unknown)=>work()}))
vi.mock("@/lib/analysis/internal-usage",()=>({withInternalUsage:(_j:unknown,_s:unknown,work:()=>unknown)=>work()}))
import { measureResponse } from "@/lib/analysis/measure-response"
beforeEach(()=>{vi.resetAllMocks();mocks.enabled.mockReturnValue(true);mocks.journal.mockImplementation((_j,_p,_q,work)=>work());mocks.query.mockResolvedValue({response:"Brand",metadata:{completionStatus:"normal",truncated:false}})})
it("shares the timeout, system prompt, metering and persisted run identity",async()=>{
 const r=await measureResponse("j","CHATGPT","q",0,"monitor:cycle")
 expect(r.response).toBe("Brand")
 expect(mocks.query.mock.calls[0][1]).toContain("helpful assistant")
 expect(mocks.query.mock.calls[0][2].signal).toBeInstanceOf(AbortSignal)
 expect(mocks.journal.mock.calls[0][5]).toBe("monitor:cycle")
})
it("retains filtered diagnostics in the journal then rejects a visibility result",async()=>{
 mocks.query.mockResolvedValue({response:"blocked",metadata:{completionStatus:"filtered",truncated:false}})
 await expect(measureResponse("j","CHATGPT","q",0,"monitor:cycle")).rejects.toThrow("filtered")
 expect(mocks.journal).toHaveBeenCalledTimes(1)
})
it("does not silently make an unrecorded monitoring request",async()=>{
 mocks.enabled.mockReturnValue(false)
 await expect(measureResponse("j","CHATGPT","q",0,"monitor:cycle")).rejects.toThrow("requires journal")
 expect(mocks.query).not.toHaveBeenCalled()
})

afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
it("persists missing-search diagnostics before rejecting an ordinary text answer in search mode",async()=>{
 vi.stubEnv("SEARCH_PILOT_ENABLED","true");vi.stubEnv("OPENAI_API_KEY","unit-test")
 const payload={status:"completed",model:"actual",output:[{type:"message",role:"assistant",id:"m",status:"completed",content:[{type:"output_text",text:"Brand",annotations:[]}]}]}
 vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify(payload))))
 await expect(measureResponse("j","OPENAI_SEARCH_BY_RU","q",0,"search:plan")).rejects.toThrow("Search execution not confirmed")
 expect(mocks.journal).toHaveBeenCalledTimes(1)
 const request=mocks.journal.mock.calls[0][3]
 vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify(payload))))
 expect((await request()).evidence.searchExecution.status).toBe("missing")
})
it("does not run search without its flag or inside the ordinary audit namespace",async()=>{
 await expect(measureResponse("j","OPENAI_SEARCH_BY_RU","q")).rejects.toThrow("isolated pilot")
 vi.stubEnv("SEARCH_PILOT_ENABLED","true")
 await expect(measureResponse("j","OPENAI_SEARCH_BY_RU","q",0,"audit")).rejects.toThrow("isolated pilot")
 expect(mocks.journal).not.toHaveBeenCalled()
})
it("uses the common persisted path for Yandex generative search while preserving unknown model identity",async()=>{
 vi.stubEnv("SEARCH_PILOT_ENABLED","true");vi.stubEnv("YANDEX_SEARCH_API_KEY","unit-test");vi.stubEnv("YANDEX_SEARCH_FOLDER_ID","folder")
 const payload={message:{role:"ROLE_ASSISTANT",content:"Brand"},sources:[{url:"https://brand.test",title:"Brand",used:true},{url:"https://consulted.test",used:false}],searchQueries:[{text:"shops",reqId:"yandex-search"}]}
 const fetch=vi.fn(async()=>new Response(JSON.stringify(payload)));vi.stubGlobal("fetch",fetch)
 const r=await measureResponse("j","YANDEX_SEARCH_BE_RU","q",0,"search:yandex-plan")
 expect(r.evidence.responseMetadata).toMatchObject({resolvedModel:null,completionStatus:"normal",finishReason:null})
 expect(r.evidence.searchExecution?.status).toBe("completed")
 expect(r.evidence.links.filter(l=>l.origin==="provider_citation").map(l=>l.url)).toEqual(["https://brand.test"])
 expect(mocks.journal.mock.calls[0][5]).toBe("search:yandex-plan")
 const request=fetch.mock.calls[0] as unknown as [string,RequestInit]
 expect(JSON.parse(request[1].body as string).messages).toEqual([{role:"ROLE_USER",content:"q"}])
})
