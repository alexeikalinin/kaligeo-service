import { afterEach,beforeEach,expect,it,vi } from "vitest"
import { NextRequest } from "next/server"
import { coverageJob,coverageGroups,coverageCards,coverageReview } from "@/tests/fixtures/panel-coverage"
const m=vi.hoisted(()=>({cookies:vi.fn(),load:vi.fn(),save:vi.fn()}))
vi.mock("next/headers",()=>({cookies:m.cookies}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUnique:m.load},$executeRaw:m.save}}))
import { GET,POST } from "@/app/api/report/[id]/coverage/route"
const params={params:Promise.resolve({id:"job"})}
let job:ReturnType<typeof coverageJob>&{analysisSnapshot:ReturnType<typeof coverageJob>["analysisSnapshot"]&{panelCoverage?:unknown}}
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv("PANEL_COVERAGE_ENABLED","true");vi.stubEnv("ADMIN_SESSION_TOKEN","operator-secret")
 m.cookies.mockResolvedValue({get:()=>({value:"operator-secret"})})
 job=coverageJob();m.load.mockImplementation(async()=>structuredClone(job))
 m.save.mockImplementation(async(_sql,...values:unknown[])=>{
  const next=values.find(v=>typeof v==="string"&&v.startsWith('{"version":"panel-coverage-v1"'))
  if(next)job.analysisSnapshot.panelCoverage=JSON.parse(next as string)
  return 1
 })
})
afterEach(()=>vi.unstubAllEnvs())
const post=(body:unknown,origin="https://app.test")=>POST(new NextRequest("https://app.test/api/report/job/coverage",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)}),params)
it("uses the actual approved business/cards scope and preserves sibling snapshot state",async()=>{
 const plan=await post({operation:"set-plan",revision:0,groups:coverageGroups,...coverageReview})
 expect(plan.status).toBe(200)
 expect((await plan.json()).summary.coveredGroups).toBe(0)
 const assigned=await post({operation:"assign-question",revision:1,groupId:"delivery",query:coverageCards[0].query,quote:coverageCards[0].query,...coverageReview})
 const result=await assigned.json()
 expect(assigned.status).toBe(200);expect(result.summary.coveredGroups).toBe(1);expect(result.summary.groupCoverage).toBe(50)
 expect(job.analysisSnapshot.sibling).toBe("preserve")
 expect(m.load.mock.calls[0][0].where).toEqual({id:"job"})
 const sql=m.save.mock.calls[0][0].join(" ")
 expect(sql).toContain("generatedQueries");expect(sql).toContain("questionCards");expect(sql).toContain("businessMapReview");expect(sql).toContain("revision")
})
it("requires operator auth, same origin and an explicit feature flag",async()=>{
 m.cookies.mockResolvedValue({get:()=>undefined})
 expect((await post({})).status).toBe(403)
 expect(m.load).not.toHaveBeenCalled()
 m.cookies.mockResolvedValue({get:()=>({value:"operator-secret"})})
 expect((await post({},"https://other.test")).status).toBe(403)
 vi.stubEnv("PANEL_COVERAGE_ENABLED","false")
 expect((await GET(new NextRequest("https://app.test"),params)).status).toBe(503)
 expect(m.save).not.toHaveBeenCalled()
})
it("rejects stale revision and source review before writing and a concurrent CAS change after validation",async()=>{
 m.save.mockResolvedValueOnce(0)
 const conflict=await post({operation:"set-plan",revision:0,groups:coverageGroups,...coverageReview})
 expect(conflict.status).toBe(409)
 m.save.mockClear();job.analysisSnapshot.questionReview.state="pending"
 expect((await post({operation:"set-plan",revision:0,groups:coverageGroups,...coverageReview})).status).toBe(409)
 expect(m.save).not.toHaveBeenCalled()
})
it("keeps changed card semantics visible as stale N/A rather than reusing old coverage",async()=>{
 await post({operation:"set-plan",revision:0,groups:coverageGroups,...coverageReview})
 job.analysisSnapshot.questionCards[0].need="changed semantic topic"
 const result=await GET(new NextRequest("https://app.test"),params)
 expect(result.status).toBe(200)
 expect((await result.json()).summary.state).toBe("stale")
 expect(result.headers.get("cache-control")).toContain("no-store")
})
it("requires an explicit human attestation and exact evidence quote",async()=>{
 expect((await post({operation:"set-plan",revision:0,groups:coverageGroups,...coverageReview,humanAttestation:false})).status).toBe(400)
 expect(m.save).not.toHaveBeenCalled()
 await post({operation:"set-plan",revision:0,groups:coverageGroups,...coverageReview})
 const response=await post({operation:"assign-question",revision:1,groupId:"delivery",query:coverageCards[0].query,quote:"fabricated",...coverageReview})
 expect(response.status).toBe(400)
 expect(m.save).toHaveBeenCalledTimes(1)
})
