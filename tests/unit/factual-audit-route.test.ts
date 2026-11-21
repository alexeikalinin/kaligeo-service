import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { mapHash } from "@/lib/questions/business-map"
import { factMap, factAnswer, reviewInput } from "@/tests/fixtures/factual-audit"
const m=vi.hoisted(()=>({cookies:vi.fn(),load:vi.fn(),save:vi.fn(),query:vi.fn(),observation:vi.fn(),fetch:vi.fn()}))
vi.mock("next/headers",()=>({cookies:m.cookies}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUnique:m.load},queryResult:{findFirst:m.query},measurementObservation:{findFirst:m.observation},$executeRaw:m.save}}))
vi.mock("@/lib/analysis/public-page-fetch",()=>({fetchPublicPage:m.fetch}))
import { GET, POST } from "@/app/api/report/[id]/facts/route"
const context={params:Promise.resolve({id:"job"})}
let job:{id:string;status:string;analysisSnapshot:Record<string,unknown>}
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv("FACTUAL_AUDIT_ENABLED","true");vi.stubEnv("ADMIN_SESSION_TOKEN","operator-secret")
 m.cookies.mockResolvedValue({get:()=>({value:"operator-secret"})})
 job={id:"job",status:"COMPLETED",analysisSnapshot:{sentinel:"keep",businessMap:factMap,businessMapReview:{state:"approved",hash:mapHash(factMap)}}}
 m.load.mockImplementation(async()=>structuredClone(job))
 m.save.mockImplementation(async(_sql,...values:unknown[])=>{const next=values.find(v=>typeof v==="string"&&v.startsWith('{"version":"factual-audit-v1"'));if(next)job.analysisSnapshot.factualAudit=JSON.parse(next as string);return 1})
 m.query.mockResolvedValue({id:factAnswer.id,response:factAnswer.response,platform:factAnswer.platform,query:factAnswer.query,createdAt:factAnswer.recordedAt,sources:["https://brand.test/about"]})
 m.fetch.mockResolvedValue({url:"https://brand.test/about",status:200,headers:{"content-type":"text/html"},body:"<p>Адрес: Минск.</p>",redirects:[]})
})
afterEach(()=>vi.unstubAllEnvs())
function post(body:unknown,origin="https://app.test"){return POST(new NextRequest("https://app.test/api/report/job/facts",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)}),context)}
async function setupClaim(){
 const source=await (await post({operation:"capture-source",revision:0,url:"https://brand.test/about"})).json()
 expect(source.audit.revision).toBe(1)
 const sourceId=source.audit.sources[0].id
 const draft=await post({operation:"draft-fact",revision:1,factId:"address",entityId:"brand",predicate:"office-address",value:"Минск",sourceId,sourceQuote:"Адрес: Минск.",validFrom:"2026-01-01T00:00:00Z",validUntil:null})
 expect(draft.status).toBe(200)
 expect((await post({operation:"approve-fact",revision:2,factId:"address",factVersion:1,...reviewInput})).status).toBe(200)
 const claim=await (await post({operation:"register-claim",revision:3,factId:"address",factVersion:1,answerKind:"query-result",answerId:"answer",start:0,end:factAnswer.response.length,quote:factAnswer.response})).json()
 return{sourceId,claimId:claim.audit.claims[0].id}
}
it("runs capture → fact approval → saved claim → manual verdict and source support through the actual route/service",async()=>{
 const {sourceId,claimId}=await setupClaim()
 const review=await post({operation:"review-claim",revision:4,claimId,verdict:"correct",...reviewInput})
 expect(review.status).toBe(200);expect((await review.json()).metrics.factualAccuracy).toBe(100)
 const support=await post({operation:"review-source-support",revision:5,claimId,sourceId,sourceQuote:"Адрес: Минск.",verdict:"supported",...reviewInput})
 expect(support.status).toBe(200)
 const result=await support.json()
 expect(result.metrics.sourceSupport.supportRate).toBe(100)
 expect(result.audit.claims[0].answer.hash).toHaveLength(64)
 expect(result.audit.claims[0].answer.links[0].origin).toBe("text_url")
 expect(m.query.mock.calls[0][0].where).toEqual({id:"answer",jobId:"job"})
 expect(job.analysisSnapshot.sentinel).toBe("keep")
 const res=await GET(new NextRequest("https://app.test/api/report/job/facts"),context)
 expect(res.headers.get("cache-control")).toBe("private, no-store")
 expect((await res.json()).audit.events).toHaveLength(6)
})
it("denies shared report tokens, unauthenticated access and cross-origin writes before database reads",async()=>{
 m.cookies.mockResolvedValue({get:()=>undefined})
 expect((await GET(new NextRequest("https://app.test/api/report/job/facts?token=shared"),context)).status).toBe(403)
 expect((await post({})).status).toBe(403)
 m.cookies.mockResolvedValue({get:()=>({value:"operator-secret"})})
 expect((await post({},"https://other.test")).status).toBe(403)
 expect(m.load).not.toHaveBeenCalled();expect(m.fetch).not.toHaveBeenCalled()
})
it("requires current revision and handles a concurrent CAS failure without overwriting sibling snapshot fields",async()=>{
 await setupClaim()
 expect((await post({operation:"capture-source",revision:0,url:"https://brand.test/about"})).status).toBe(409)
 expect(m.fetch).toHaveBeenCalledTimes(1)
 m.save.mockResolvedValueOnce(0)
 const res=await post({operation:"capture-source",revision:4,url:"https://brand.test/about"})
 expect(res.status).toBe(409)
 const stored=job.analysisSnapshot.factualAudit as {revision:number};expect(stored.revision).toBe(4)
 expect(job.analysisSnapshot.sentinel).toBe("keep")
 const sql=m.save.mock.calls[0][0].join(" ")
 expect(sql).toContain("jsonb_set");expect(sql).toContain("businessMapReview")
})
it("rejects a stale business scope and a response from another audit",async()=>{
 job.analysisSnapshot.businessMapReview={state:"pending",hash:mapHash(factMap)}
 expect((await post({operation:"capture-source",revision:0,url:"https://brand.test/about"})).status).toBe(409)
 expect(m.fetch).not.toHaveBeenCalled()
 job.analysisSnapshot.businessMapReview={state:"approved",hash:mapHash(factMap)}
 const {claimId}=await setupClaim()
 m.query.mockResolvedValue(null)
 expect((await post({operation:"review-claim",revision:4,claimId,verdict:"correct",...reviewInput})).status).toBe(400)
})
it("rejects changed raw answers and unsafe or failed source captures without recording a verdict",async()=>{
 const {claimId}=await setupClaim()
 m.query.mockResolvedValue({...factAnswer,createdAt:factAnswer.recordedAt,response:"Changed"})
 expect((await post({operation:"review-claim",revision:4,claimId,verdict:"correct",...reviewInput})).status).toBe(400)
 m.fetch.mockRejectedValue(new Error("private network details"))
 const res=await post({operation:"capture-source",revision:4,url:"http://127.0.0.1/secret"})
 expect(res.status).toBe(400);expect(JSON.stringify(await res.json())).not.toContain("private network details")
 expect((job.analysisSnapshot.factualAudit as {revision:number}).revision).toBe(4)
})
it("keeps feature disabled by default and rejects oversized operation inputs",async()=>{
 vi.stubEnv("FACTUAL_AUDIT_ENABLED","")
 expect((await GET(new NextRequest("https://app.test/api/report/job/facts"),context)).status).toBe(503)
 vi.stubEnv("FACTUAL_AUDIT_ENABLED","true")
 expect((await post({padding:"a".repeat(30001)})).status).toBe(413)
 expect(m.load).not.toHaveBeenCalled()
})

it("returns N/A on read after the approved business scope changes while preserving the private review history",async()=>{
 const {claimId}=await setupClaim()
 await post({operation:"review-claim",revision:4,claimId,verdict:"correct",...reviewInput})
 const changed={...factMap,unknowns:["New scope context"]}
 job.analysisSnapshot.businessMap=changed;job.analysisSnapshot.businessMapReview={state:"approved",hash:mapHash(changed)}
 const result=await (await GET(new NextRequest("https://app.test/api/report/job/facts"),context)).json()
 expect(result.metrics).toBeNull();expect(result.readStatus).toBe("stale-scope")
 expect(result.audit.reviews).toHaveLength(1);expect(result.notes.join(" ")).toContain("N/A")
})
it("revalidates deleted or changed source answers on GET and exposes only safe public context",async()=>{
 const {claimId}=await setupClaim()
 await post({operation:"review-claim",revision:4,claimId,verdict:"correct",...reviewInput})
 const {factualReportContext}=await import("@/lib/facts/service")
 const valid=await factualReportContext("job",job.analysisSnapshot)
 expect(valid.metrics?.factualAccuracy).toBe(100)
 expect(JSON.stringify(valid)).not.toContain("rawHash");expect(JSON.stringify(valid)).not.toContain("QA operator")
 m.query.mockResolvedValue(null)
 const missing=await (await GET(new NextRequest("https://app.test/api/report/job/facts"),context)).json()
 expect(missing.metrics).toBeNull();expect(missing.readStatus).toBe("stale-answers")
 m.query.mockResolvedValue({id:factAnswer.id,response:factAnswer.response,platform:"CLAUDE",query:factAnswer.query,createdAt:factAnswer.recordedAt,sources:["https://brand.test/about"]})
 const changed=await factualReportContext("job",job.analysisSnapshot)
 expect(changed.metrics).toBeNull();expect(changed.notes.join(" ")).toContain("N/A")
})
