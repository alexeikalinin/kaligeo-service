import { describe, it, expect, vi, beforeEach } from "vitest"
const { query, upsert, measured, configured } = vi.hoisted(() => ({ query: vi.fn(), upsert: vi.fn(), measured: vi.fn(), configured:vi.fn(()=>true) }))
vi.mock("@/lib/ai-clients", () => ({ AI_CLIENTS: { YANDEXGPT: { queryMeasured:query,isConfigured:configured }, PERPLEXITY: { queryMeasured: measured } } }))
vi.mock("@/lib/prisma", () => ({ prisma: { $executeRaw:vi.fn().mockResolvedValue(1),queryResult: { upsert } } }))
import { executeQueriesOnPlatform } from "@/trigger/steps/execute-queries"
describe("Unavailable platform evidence", () => {
  beforeEach(() => { vi.clearAllMocks() })
  it("retains failed questions, stops repeated failures and never saves them as zero-visibility answers", async () => {
    query.mockRejectedValue(new TypeError("fetch failed"))
    const outcome = await executeQueriesOnPlatform("qa-1", ["q1", "q2", "q3", "q4", "q5"], "YANDEXGPT", "Brand", "https://brand.example", [])
    expect(query).toHaveBeenCalledTimes(3)
    expect(upsert).not.toHaveBeenCalled()
    expect(outcome.results).toEqual([])
    expect(outcome.failures.map(f => f.query)).toEqual(["q1", "q2", "q3", "q4", "q5"])
  })
  it("treats an empty provider response as failure", async () => {
    query.mockResolvedValue(" ")
    const outcome = await executeQueriesOnPlatform("qa-1", ["q1"], "YANDEXGPT", "Brand", "https://brand.example", [])
    expect(outcome.results).toHaveLength(0)
    expect(outcome.failures).toHaveLength(1)
    expect(upsert).not.toHaveBeenCalled()
  })
})

it("never publishes a known truncated structured response as a complete answer",async()=>{
 measured.mockResolvedValue({response:"partial",citations:[],metadata:{truncated:true}})
 upsert.mockClear()
 const r=await executeQueriesOnPlatform("qa-1",["q"],"PERPLEXITY","Brand","https://brand.example",[])
 expect(r.results).toHaveLength(0)
 expect(r.failures[0].reason).toBe("measurement_quality")
 expect(upsert).not.toHaveBeenCalled()
})
it("does not project unknown or filtered structured responses as zero visibility",async()=>{
 for(const completionStatus of ["unknown","filtered","tool_call"]){
  measured.mockResolvedValue({response:"text",metadata:{completionStatus,truncated:completionStatus==="unknown"?null:false}})
  upsert.mockClear()
  const r=await executeQueriesOnPlatform("qa-1",["q"],"PERPLEXITY","Brand","https://brand.example",[])
  expect(r.results).toHaveLength(0);expect(upsert).not.toHaveBeenCalled()
 }
})

it.each([{status:402,reason:"payment"},{status:401,reason:"authentication"},{status:403,reason:"access"},{status:429,code:"insufficient_quota",reason:"quota"}])("stops a permanent provider failure after one request ($reason)",async failure=>{
 query.mockReset();upsert.mockClear();query.mockRejectedValue({...failure,message:"sensitive-provider-body"})
 const r=await executeQueriesOnPlatform("qa-1",["q1","q2","q3","q4"],"YANDEXGPT","Brand","https://brand.example",[])
 expect(query).toHaveBeenCalledOnce();expect(r.results).toEqual([]);expect(r.failures).toHaveLength(4)
 expect(r.failures.every(row=>row.reason===failure.reason)).toBe(true)
 expect(r.failures.slice(1).every(row=>row.skipped)).toBe(true)
 expect(JSON.stringify(r)).not.toContain("sensitive-provider-body");expect(upsert).not.toHaveBeenCalled()
})
it("does not mislabel a network timeout as missing balance",async()=>{
 query.mockReset();query.mockRejectedValue(new Error("request timed out"))
 const r=await executeQueriesOnPlatform("qa-1",["q1"],"YANDEXGPT","Brand","https://brand.example",[])
 expect(r.failures[0].reason).toBe("timeout");expect(r.failures[0].error).not.toContain("баланс")
})

it("does not pay for any question when the adapter is unconfigured",async()=>{
 configured.mockReturnValueOnce(false);query.mockClear();upsert.mockClear()
 const r=await executeQueriesOnPlatform("qa-1",["q1","q2"],"YANDEXGPT","Brand","https://brand.example",[])
 expect(query).not.toHaveBeenCalled();expect(upsert).not.toHaveBeenCalled()
 expect(r.failures).toHaveLength(2);expect(r.failures.every(row=>row.reason==="unconfigured"&&row.skipped)).toBe(true)
})
