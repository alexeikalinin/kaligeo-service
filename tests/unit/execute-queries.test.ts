import { describe, it, expect, vi, beforeEach } from "vitest"
const { query, upsert, measured } = vi.hoisted(() => ({ query: vi.fn(), upsert: vi.fn(), measured: vi.fn() }))
vi.mock("@/lib/ai-clients", () => ({ AI_CLIENTS: { YANDEXGPT: { query }, PERPLEXITY: { queryMeasured: measured } } }))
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
 expect(r.failures[0].error).toContain("Truncated")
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
