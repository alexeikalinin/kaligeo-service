import { beforeEach, afterEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { geoReportJob } from "@/tests/fixtures/geo-report"
import { mapHash } from "@/lib/questions/business-map"
import { factualOperatorScope } from "@/lib/facts/operator-scope"
const m=vi.hoisted(()=>({job:vi.fn(),answers:vi.fn(),cookie:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUnique:m.job},queryResult:{findMany:m.answers}}}))
vi.mock("next/headers",()=>({cookies:async()=>({get:m.cookie})}))
import { GET } from "@/app/api/admin/jobs/[id]/route"
function approved(){const job=geoReportJob();return{...job,analysisSnapshot:{...job.analysisSnapshot,businessMapReview:{state:"approved",hash:mapHash(job.analysisSnapshot.businessMap)}}}}
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("ADMIN_SESSION_TOKEN","operator-test");vi.stubEnv("FACTUAL_AUDIT_ENABLED","true");m.cookie.mockReturnValue({value:"operator-test"});const job=approved();m.job.mockResolvedValue({id:job.id,status:job.status,analysisSnapshot:job.analysisSnapshot,report:{id:"report"}});m.answers.mockResolvedValue([{id:"a",platform:"CHATGPT",query:"q",response:"Brand"}])})
afterEach(()=>vi.unstubAllEnvs())
const request=()=>GET(new NextRequest("https://app.kaligeo.by/api/admin/jobs/geo"),{params:Promise.resolve({id:"geo"})})
it("only offers currently approved supported scope after completion, never enabling the feature",()=>{
 const job=approved()
 expect(factualOperatorScope(job,true)).toMatchObject({available:true,entities:[{id:"company",name:"Brand"}]})
 expect(factualOperatorScope(job,false).available).toBe(false)
 expect(factualOperatorScope({...job,status:"ANALYZING"},true).available).toBe(false)
 job.analysisSnapshot.businessMap.entities[0].name="Changed"
 expect(factualOperatorScope(job,true).available).toBe(false)
 expect(factualOperatorScope({...job,analysisSnapshot:null},true).available).toBe(false)
})
it("passes only the explicit operator projection after authentication; hides raw snapshot",async()=>{
 const response=await request(),body=await response.json()
 expect(response.status).toBe(200)
 expect(body.factualUi).toMatchObject({available:true,answers:[{id:"a",response:"Brand"}]})
 expect(body).not.toHaveProperty("analysisSnapshot")
 expect(response.headers.get("Cache-Control")).toContain("no-store")
 m.cookie.mockReturnValue({value:"wrong"})
 expect((await request()).status).toBe(401)
 expect(m.answers).toHaveBeenCalledTimes(1)
})
it("does not read or expose saved answers when disabled or business approval is stale",async()=>{
 vi.stubEnv("FACTUAL_AUDIT_ENABLED","false")
 expect((await (await request()).json()).factualUi.available).toBe(false)
 expect(m.answers).not.toHaveBeenCalled()
 vi.stubEnv("FACTUAL_AUDIT_ENABLED","true")
 const job=approved();job.analysisSnapshot.businessMapReview.hash="stale"
 m.job.mockResolvedValue({status:job.status,analysisSnapshot:job.analysisSnapshot})
 expect((await (await request()).json()).factualUi.available).toBe(false)
 expect(m.answers).not.toHaveBeenCalled()
})
