import { beforeEach, expect, it, vi } from "vitest"
const state = vi.hoisted(() => ({ row: null as Record<string, unknown> | null, attempts: [] as Record<string, unknown>[] }))
vi.mock("@/lib/prisma", () => {
  const store = {
    measurementObservation: {
      findUnique: vi.fn(async()=>state.row),
      upsert: vi.fn(async ({create}) => state.row ?? (state.row={...create,status:"PENDING",response:null,sourceEvidence:null})),
      updateMany: vi.fn(async ({where,data}) => {
        if (!state.row || (where.leaseToken && state.row.leaseToken!==where.leaseToken)) return {count:0}
        if (where.OR && (state.row.status==="COMPLETED" || (state.row.leaseExpiresAt && +(state.row.leaseExpiresAt as Date)>Date.now()))) return {count:0}
        Object.assign(state.row,data); return {count:1}
      }),
    },
    measurementAttempt: {
      create: vi.fn(async ({data})=> {state.attempts.push({...data,status:"RUNNING"})}),
      update: vi.fn(async ({where,data})=>Object.assign(state.attempts.find(a=>a.id===where.id)!,data)),
      updateMany: vi.fn(async ({where,data})=> { for(const a of state.attempts) if((!where.id||a.id===where.id)&&(!where.observationId||a.observationId===where.observationId)&&a.status===where.status) Object.assign(a,data) }),
    },
  }
  return {prisma:{...store,$transaction:async (fn: (tx: typeof store)=>unknown)=>fn(store)}}
})
import { obtainObservation, observationId } from "@/lib/analysis/measurement-journal"
import { buildSourceEvidence } from "@/lib/analysis/source-evidence"
import { parseSearchResponse } from "@/lib/ai-clients/openai-search"
beforeEach(()=>{state.row=null;state.attempts=[];vi.clearAllMocks()})
const answer = {response:"Answer",evidence:buildSourceEvidence("Answer",[])}
it("keeps retries in one trial but distinct trials have distinct identities",()=>{
  expect(observationId("j","CHATGPT","q")).toBe(observationId("j","CHATGPT","q",0))
  expect(observationId("j","CHATGPT","q",1)).not.toBe(observationId("j","CHATGPT","q",0))
  expect(()=>observationId("j","CHATGPT","q",-1)).toThrow()
})
it("replays a completed raw observation without another paid call",async()=>{
  const work=vi.fn().mockResolvedValue(answer)
  expect(await obtainObservation("j","CHATGPT","q",work)).toEqual(expect.objectContaining(answer))
  expect(await obtainObservation("j","CHATGPT","q",work)).toEqual(expect.objectContaining(answer))
  expect(work).toHaveBeenCalledTimes(1)
  expect(state.attempts).toHaveLength(1)
  expect(state.row?.status).toBe("COMPLETED")
})
it("records failure and allows a new attempt on the same observation",async()=>{
  const work=vi.fn().mockRejectedValueOnce(new Error("secret upstream body")).mockResolvedValue(answer)
  await expect(obtainObservation("j","CHATGPT","q",work)).rejects.toThrow()
  expect(state.row?.status).toBe("FAILED")
  await obtainObservation("j","CHATGPT","q",work)
  expect(state.attempts.map(a=>a.status)).toEqual(["FAILED","COMPLETED"])
  expect(JSON.stringify(state.attempts)).not.toContain("secret")
})
it("does not run a second provider call while a lease is active",async()=>{
  let finish!: (value: typeof answer)=>void
  const running=obtainObservation("j","CHATGPT","q",()=>new Promise(resolve=>{finish=resolve}))
  await vi.waitFor(()=>expect(finish).toBeTypeOf("function"))
  const other=vi.fn()
  await expect(obtainObservation("j","CHATGPT","q",other)).rejects.toThrow("in progress")
  expect(other).not.toHaveBeenCalled()
  finish(answer);await running
})
it("does not save an empty answer as completed",async()=>{
  await expect(obtainObservation("j","CHATGPT","q",async()=>({...answer,response:" "}))).rejects.toThrow("Empty")
  expect(state.row?.status).toBe("FAILED")
})

it("preserves the original observation time when rebuilding the projection",async()=>{
  const first=await obtainObservation("j","CHATGPT","q",async()=>answer)
  const replay=await obtainObservation("j","CHATGPT","q",async()=>{throw new Error("must not call")})
  expect(replay.observedAt).toEqual(first.observedAt)
})
it("recovers an expired lease and keeps the interrupted attempt in history",async()=>{
  const promise=obtainObservation("j","CHATGPT","q",async()=>answer)
  await promise
  state.row!.status="RUNNING";state.row!.leaseExpiresAt=new Date(0);state.row!.leaseToken="old"
  state.attempts.push({id:"old",observationId:state.row!.id,status:"RUNNING"})
  await obtainObservation("j","CHATGPT","q",async()=>answer)
  expect(state.attempts.find(a=>a.id==="old")?.status).toBe("ABANDONED")
})
it("persists an explicitly scheduled independent trial number",async()=>{
  await obtainObservation("j","CHATGPT","q",async()=>answer,2)
  expect(state.row?.trial).toBe(2)
  expect(state.row?.id).toBe(observationId("j","CHATGPT","q",2))
})
it("retains empty filtered diagnostics without turning them into a visibility answer",async()=>{
 const {responseMetadata,responseEligibility}=await import("@/lib/ai-clients/response-metadata")
 const diagnostic={response:"",evidence:{...answer.evidence,responseMetadata:responseMetadata({dialect:"gemini",blockReason:"SAFETY"})}}
 const result=await obtainObservation("j","GEMINI","q",async()=>diagnostic)
 expect(state.row?.status).toBe("COMPLETED")
 expect(result.evidence.responseMetadata?.completionStatus).toBe("filtered")
 expect(responseEligibility(result.evidence.responseMetadata,result.response).mention).toBe(false)
})
it("separates monitoring runs from the original audit and from different cycles",()=>{
 expect(observationId("j","CHATGPT","q",0,"monitor:a")).not.toBe(observationId("j","CHATGPT","q",0))
 expect(observationId("j","CHATGPT","q",0,"monitor:a")).not.toBe(observationId("j","CHATGPT","q",0,"monitor:b"))
})
it("replays a search observation with the same frozen search contract without another paid call",async()=>{
 const work=vi.fn().mockResolvedValue(answer)
 await obtainObservation("j","OPENAI_SEARCH_BY_RU","q",work,0,"search:plan")
 await obtainObservation("j","OPENAI_SEARCH_BY_RU","q",work,0,"search:plan")
 expect(work).toHaveBeenCalledTimes(1)
 expect((state.row?.contract as {surfaces:{search:boolean;requestedLocale:string}[]}).surfaces[0]).toMatchObject({search:true,requestedLocale:"ru-BY"})
 expect(state.row?.runKey).toBe("search:plan")
})
it("roundtrips typed search billing evidence in persisted JSON and cache replay without calling the provider",async()=>{
 const measured=parseSearchResponse({service_tier:"default",prompt_cache_retention:"24h",usage:{input_tokens:12781,output_tokens:350,total_tokens:13131,input_tokens_details:{cached_tokens:0,cache_write_tokens:4375,cache_write_tokens_details:{ttl_30m_tokens:4375,ttl_12h_tokens:0}},output_tokens_details:{reasoning_tokens:51}},status:"completed",model:"fixture",output:[{type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:"Brand",annotations:[]}]}]})
 const raw={response:measured.response,evidence:{...buildSourceEvidence(measured.response,measured.citations,true),responseMetadata:measured.metadata,searchExecution:measured.searchExecution}}
 const work=vi.fn().mockResolvedValue(raw)
 await obtainObservation("j","OPENAI_SEARCH_BY_RU","q",work,0,"search:billing")
 const persisted=JSON.parse(JSON.stringify(state.row!.sourceEvidence))
 expect(persisted.searchExecution.billingEvidence).toEqual(measured.searchExecution?.billingEvidence)
 expect(persisted.searchExecution.billingEvidence).toMatchObject({status:"reported",ordinaryInputTokens:8406,cachedInputTokens:0,cacheWriteTokensDetails:{ttl30mTokens:4375,ttl12hTokens:0},serviceTier:"default",promptCacheRetention:"24h"})
 state.row!.sourceEvidence=persisted
 const replay=await obtainObservation("j","OPENAI_SEARCH_BY_RU","q",work,0,"search:billing")
 expect(replay.evidence.searchExecution?.billingEvidence).toEqual(measured.searchExecution?.billingEvidence)
 expect(work).toHaveBeenCalledTimes(1)
 expect(state.attempts).toHaveLength(1)
})

it("does not trust an unchanged hash when cached contract content or run identity changed",async()=>{
 const work=vi.fn().mockResolvedValue(answer)
 await obtainObservation("j","CHATGPT","q",work)
 const contract=state.row!.contract as {surfaces:{model:string}[]}
 contract.surfaces[0].model="different-model"
 await expect(obtainObservation("j","CHATGPT","q",work)).rejects.toThrow("contract mismatch")
 expect(work).toHaveBeenCalledTimes(1)
})
it("does not replay a completed cache record with missing timestamp or malformed evidence",async()=>{
 const work=vi.fn().mockResolvedValue(answer)
 await obtainObservation("j","CHATGPT","q",work)
 state.row!.observedAt=null
 await expect(obtainObservation("j","CHATGPT","q",work)).rejects.toThrow("evidence contract unavailable")
 expect(work).toHaveBeenCalledTimes(1)
})

// The real PostgreSQL concurrency case also covers this fallback.
it("handles a concurrent insert conflict through the existing contract and lease policy",async()=>{
 const {prisma}=await import("@/lib/prisma"),{createMeasurementPassport}=await import("@/lib/analysis/measurement-passport")
 state.row={id:observationId("job","CHATGPT","race"),jobId:"job",platform:"CHATGPT",query:"race",trial:0,runKey:"audit",contract:createMeasurementPassport(["CHATGPT"],["race"]),status:"RUNNING",leaseExpiresAt:new Date(Date.now()+60000),response:null,sourceEvidence:null}
 vi.mocked(prisma.measurementObservation.upsert).mockRejectedValueOnce(Object.assign(new Error("insert race"),{code:"P2002"}))
 const work=vi.fn()
 await expect(obtainObservation("job","CHATGPT","race",work)).rejects.toThrow("in progress")
 expect(work).not.toHaveBeenCalled()
})
it("does not hide an unrelated unique failure when no winner exists",async()=>{
 const {prisma}=await import("@/lib/prisma"),error=Object.assign(new Error("other unique failure"),{code:"P2002"})
 vi.mocked(prisma.measurementObservation.upsert).mockRejectedValueOnce(error)
 const work=vi.fn()
 await expect(obtainObservation("job","CHATGPT","race",work)).rejects.toBe(error)
 expect(work).not.toHaveBeenCalled()
})
