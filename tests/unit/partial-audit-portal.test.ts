import * as React from "react"
import {renderToStaticMarkup} from "react-dom/server"
import {beforeEach,afterEach,expect,it,vi} from "vitest"
import {geoReportJob} from "@/tests/fixtures/geo-report"
const m=vi.hoisted(()=>({session:vi.fn(),plans:vi.fn(),find:vi.fn(),list:vi.fn(),client:vi.fn(),count:vi.fn()}))
vi.mock("@/lib/client-session",()=>({getClientSession:m.session}))
vi.mock("next/headers",()=>({headers:async()=>new Headers({host:"app.kaligeo.by"})}))
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(`REDIRECT:${url}`)}}))
vi.mock("@/lib/prisma",()=>({prisma:{subscription:{findMany:m.plans},auditJob:{findFirst:m.find,findMany:m.list,count:m.count},client:{findUnique:m.client}}}))
import AuditRedirectPage from "@/app/my/(portal)/audits/[id]/page"
import DashboardPage from "@/app/my/(portal)/dashboard/page"
function partial(){const job={...geoReportJob(),tier:"BASIC",status:"FAILED",report:null,clientId:"owner",market:"by"};job.queryResults.shift();Object.assign(job.analysisSnapshot,{partialAudit:{version:"basic-partial-audit-v1"}});return job}
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal("React",React);m.plans.mockResolvedValue([]);m.session.mockResolvedValue("owner");m.client.mockResolvedValue({displayName:"Owner"});m.count.mockResolvedValue(0)})
afterEach(()=>vi.unstubAllGlobals())
const props={params:Promise.resolve({id:"geo"})}
it("routes the authenticated owner to an inspectable partial report using its token",async()=>{
 m.find.mockResolvedValue(partial())
 await expect(AuditRedirectPage(props)).rejects.toThrow("REDIRECT:/report/geo?token=secret-token")
 expect(m.find.mock.calls[0][0].where).toEqual({id:"geo",clientId:"owner",market:"by"})
})
it("does not reveal a report token without a session or matching ownership/market",async()=>{
 m.session.mockResolvedValueOnce(null)
 await expect(AuditRedirectPage(props)).rejects.toThrow("REDIRECT:/my/login")
 expect(m.find).not.toHaveBeenCalled()
 m.find.mockResolvedValue(null)
 await expect(AuditRedirectPage(props)).rejects.toThrow("REDIRECT:/my/dashboard")
})
it("keeps ordinary failures on the status page instead of granting a partial-report path",async()=>{
 m.find.mockResolvedValue({...partial(),analysisSnapshot:null})
 await expect(AuditRedirectPage(props)).rejects.toThrow("REDIRECT:/audit/geo")
})
it("links partial customer jobs through the authenticated redirect and does not print tokens or generic failure notices",async()=>{
 m.list.mockResolvedValueOnce([]).mockResolvedValueOnce([partial()]).mockResolvedValueOnce([])
 const html=renderToStaticMarkup(await DashboardPage())
 expect(html).toContain('href="/my/audits/geo"')
 expect(html).toContain("Частичный аудит — открыть полученные ответы")
 expect(html).not.toContain('href="/audit/geo"')
 expect(html).not.toContain("secret-token");expect(html).not.toContain("Ошибка выполнения")
})
it("makes an isolated QA partial audit reachable from the QA section too",async()=>{
 m.list.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{...partial(),source:"qa-acceptance"}])
 const html=renderToStaticMarkup(await DashboardPage())
 expect(html).toContain('href="/my/audits/geo"');expect(html).toContain("Частичный аудит — открыть полученные ответы")
 expect(html).not.toContain("Ошибка проверки");expect(html).not.toContain("secret-token")
})

it("separates short checks and full reports in the signed-in customer subscription",async()=>{
 m.list.mockResolvedValue([])
 const now=new Date().toISOString()
 const job={tier:"MONITOR_AGENT",chatMessagesUsed:0,status:"COMPLETED",companyName:"GamePark",report:{overallScore:19},completedAt:new Date(),analysisSnapshot:{monitoringCadence:{version:"monitoring-cadence-v1",frequency:"monthly",attemptId:"4ecea000-337f-425a-8990-aae31796e555",state:"completed",startedAt:now,finishedAt:now,nextAttemptAt:new Date(Date.parse(now)+86400000).toISOString(),lastSuccessfulAt:now,panel:{before:0.1,after:0.2}}}}
 m.plans.mockResolvedValue([{id:"s",tier:"MONITOR_AGENT",status:"ACTIVE",nextChargeAt:new Date(),auditJobs:[{...job,id:"j2"},{...job,id:"j1",report:{overallScore:14}}]}])
 const html=renderToStaticMarkup(await DashboardPage())
 expect(m.plans.mock.calls[0][0].where).toMatchObject({clientId:"owner",market:"by"})
 expect(html).not.toContain("14% → 19%") // no verified comparable panel
 for(const label of ["19%","10% → 20%","/my/audits/j2","/my/audits/j1","/my/billing"])expect(html).toContain(label)
})
