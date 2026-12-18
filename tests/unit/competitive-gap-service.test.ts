import { competitiveGapFixture as fixture } from "@/tests/fixtures/competitive-gaps"
import { beforeEach,afterEach,expect,it,vi } from "vitest"
import { NextRequest } from "next/server"
const m=vi.hoisted(()=>({write:vi.fn(),load:vi.fn(),cookie:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{$executeRaw:m.write,auditJob:{findUnique:m.load}}}))
vi.mock("next/headers",()=>({cookies:async()=>({get:m.cookie})}))
import { applyCompetitiveGapReview,competitiveGapReportContext } from "@/lib/competitive-gaps/service"
import { GET,POST } from "@/app/api/report/[id]/competitive-gaps/route"

beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("ADMIN_SESSION_TOKEN","gap-admin");vi.stubEnv("COMPETITIVE_GAPS_ENABLED","true");m.cookie.mockReturnValue({value:"gap-admin"});m.write.mockResolvedValue(1)})
afterEach(()=>vi.unstubAllEnvs())
it("binds server actor/time and trusted captures, appends immutable history and publishes only safe read-time projection",async()=>{
 const {job,input}=fixture()
 const first=await applyCompetitiveGapReview(job,input,"admin-session")
 expect(first.audit.revision).toBe(1)
 expect(first.audit.entries[0]).toMatchObject({jobId:job.id,actor:"admin-session",participantAttestation:true,review:{reviewerId:"admin-session"}})
 const snapshot={...job.analysisSnapshot,competitiveGaps:first.audit}
 const publicView=competitiveGapReportContext({...job,analysisSnapshot:snapshot})
 expect(publicView.counts?.limitedGaps).toBe(1)
 expect(publicView.entries[0].action?.effect).toBe("hypothesis")
 const serialized=JSON.stringify(publicView)
 for(const privateText of ["admin-session","rationale","Проверяющий прочитал","sourceQuote","Адрес: Минск."])expect(serialized).not.toContain(privateText)
 const next=await applyCompetitiveGapReview({...job,analysisSnapshot:snapshot},{...input,revision:1,review:{...input.review,targetReview:{...input.review.targetReview,result:"observed"}}},"admin-session")
 expect(next.audit.entries).toHaveLength(2)
 expect(next.public.counts).toMatchObject({historyEntries:2,registered:1,limitedGaps:0,noGapObserved:1})
 expect(next.audit.entries[0]).toEqual(first.audit.entries[0])
 const sql=m.write.mock.calls[0][0].join(" ")
 expect(sql).toContain("'factualAudit'");expect(sql).toContain('"competitors"');expect(sql).toContain("'competitiveGaps'->>'revision'")
})
it("stops stale scope/source/revision and CAS conflict without modifying old reviews",async()=>{
 const {job,input}=fixture()
 await expect(applyCompetitiveGapReview(job,{...input,revision:2},"admin-session")).rejects.toThrow("revision")
 expect(m.write).not.toHaveBeenCalled()
 const first=await applyCompetitiveGapReview(job,input,"admin-session")
 const snapshot={...job.analysisSnapshot,competitiveGaps:first.audit,factualAudit:structuredClone(job.analysisSnapshot.factualAudit)}
 snapshot.factualAudit.sources[0].text+=" changed"
 const view=competitiveGapReportContext({...job,analysisSnapshot:snapshot})
 expect(view.entries[0]).toMatchObject({state:"stale",action:null})
 const foreign=competitiveGapReportContext({...job,competitors:["Different"],analysisSnapshot:{...job.analysisSnapshot,competitiveGaps:first.audit}})
 expect(foreign.entries[0]).toMatchObject({state:"stale",action:null})
 m.write.mockResolvedValue(0)
 await expect(applyCompetitiveGapReview(job,input,"admin-session")).rejects.toThrow("while saving")
})
const params={params:Promise.resolve({id:"gap-job"})}
it("requires same-origin admin access and leaves flag disabled unless explicitly enabled",async()=>{
 const {job,input}=fixture();m.load.mockResolvedValue(job)
 const request=(origin:string)=>new NextRequest("https://app.kaligeo.by/api/report/gap-job/competitive-gaps",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(input)})
 expect((await POST(request("https://other.test"),params)).status).toBe(403)
 expect(m.load).not.toHaveBeenCalled()
 expect((await POST(request("https://app.kaligeo.by"),params)).status).toBe(200)
 m.cookie.mockReturnValue({value:"wrong"})
 expect((await GET(new NextRequest("https://app.kaligeo.by/api/report/gap-job/competitive-gaps"),params)).status).toBe(403)
 vi.stubEnv("COMPETITIVE_GAPS_ENABLED","false")
 expect((await POST(request("https://app.kaligeo.by"),params)).status).toBe(503)
 expect(m.write).toHaveBeenCalledTimes(1)
})
it("rejects client-supplied server identity/time and arbitrary source captures",async()=>{
 const {job,input}=fixture();m.load.mockResolvedValue(job)
 const response=await POST(new NextRequest("https://app.kaligeo.by/api/report/gap-job/competitive-gaps",{method:"POST",headers:{Origin:"https://app.kaligeo.by","Content-Type":"application/json"},body:JSON.stringify({...input,review:{...input.review,reviewerId:"fake",reviewedAt:"2020-01-01T00:00:00Z"},captures:[]})}),params)
 expect(response.status).toBe(400)
 expect(m.write).not.toHaveBeenCalled()
})
