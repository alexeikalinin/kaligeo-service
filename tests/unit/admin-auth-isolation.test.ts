import {afterEach,beforeEach,expect,it,vi} from "vitest"
import {NextRequest} from "next/server"
import {matchesAdminSession,productionDiagnosticsRuntime} from "@/lib/admin-auth"
const m=vi.hoisted(()=>({cookie:undefined as string|undefined,set:vi.fn(),effect:vi.fn(),rate:vi.fn()}))
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>m.cookie===undefined?undefined:{value:m.cookie},set:m.set})}))
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(`redirect:${url}`)}}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findMany:m.effect,findUnique:m.effect,update:m.effect,deleteMany:m.effect},queryResult:{deleteMany:m.effect},report:{deleteMany:m.effect}}}))
vi.mock("@/lib/rate-limit",()=>({checkRateLimit:m.rate}))
vi.mock("@trigger.dev/sdk/v3",()=>({tasks:{trigger:m.effect}}))
vi.mock("@/trigger/audit-pipeline",()=>({auditPipeline:{}}))
vi.mock("@/trigger/steps/generate-queries",()=>({generateQueries:m.effect,buildQueryGenPrompt:m.effect}))
vi.mock("@/lib/agents/website-analysis-agent",()=>({runWebsiteAnalysisAgent:m.effect}))
vi.mock("@/lib/agents/orchestrator",()=>({runOrchestrator:m.effect}))
vi.mock("@/lib/agents/risk-agent",()=>({runRiskAgent:m.effect}))
vi.mock("@/lib/ai-clients",()=>({AI_CLIENTS:{CHATGPT:{query:m.effect,isConfigured:m.effect}}}))
vi.mock("@/lib/notify",()=>({notifyAuditStarted:m.effect}))
vi.mock("@/lib/telegram",()=>({tg:{setWebhook:m.effect}}))
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("ADMIN_SESSION_TOKEN",undefined);m.cookie=undefined;m.rate.mockResolvedValue(true)})
afterEach(()=>vi.unstubAllEnvs())
const request=()=>new NextRequest("https://preview.example/api/admin/test?websiteUrl=example.test",{method:"POST",body:'{"ids":["job"],"platform":"CHATGPT","websiteUrl":"https://example.test"}'})
const context={params:Promise.resolve({id:"job"})}
const routes=[
 ["platform test",async()=> (await import("@/app/api/admin/platform-test/route")).GET()],
 ["query generation",async()=> (await import("@/app/api/admin/query-gen-test/route")).POST(request())],
 ["cleanup",async()=> (await import("@/app/api/admin/cleanup/route")).DELETE(request())],
 ["bulk delete",async()=> (await import("@/app/api/admin/jobs/bulk-delete/route")).POST(request())],
 ["restart",async()=> (await import("@/app/api/admin/jobs/[id]/restart/route")).POST(request(),context)],
 ["confirmation",async()=> (await import("@/app/api/admin/jobs/[id]/confirm/route")).POST(request(),context)],
 ["export",async()=> (await import("@/app/api/admin/export/route")).GET(request())],
 ["history",async()=> (await import("@/app/api/admin/audit/history/route")).GET(request())],
 ["risk",async()=> (await import("@/app/api/admin/risk/route")).GET(request())],
 ["orchestrator",async()=> (await import("@/app/api/admin/agents/route")).POST(request())],
 ["lead delete",async()=> (await import("@/app/api/admin/leads/route")).DELETE(request())],
 ["retarget export",async()=> (await import("@/app/api/admin/leads/retargeting/route")).GET(request())],
 ["campaign dispatch",async()=> (await import("@/app/api/leads/campaign/start/route")).POST(request())],
 ["Telegram setup",async()=> (await import("@/app/api/telegram/setup/route")).POST(request())],
] as const
it.each(routes)("rejects absent configuration before any provider, dispatch or database work: %s",async(_name,call)=>{
 expect((await call()).status).toBe(401)
 expect(m.effect).not.toHaveBeenCalled();expect(m.set).not.toHaveBeenCalled()
})
it.each([undefined,"","   "])("does not authenticate a missing/blank secret (%s) even with an equal presented value",secret=>{
 expect(matchesAdminSession(secret,secret)).toBe(false)
})
it("accepts only the exact configured string and reads current configuration on every request",()=>{
 vi.stubEnv("ADMIN_SESSION_TOKEN","configured")
 expect(matchesAdminSession("configured")).toBe(true)
 expect(matchesAdminSession("wrong")).toBe(false);expect(matchesAdminSession(undefined)).toBe(false)
 expect(matchesAdminSession({})).toBe(false)
 vi.stubEnv("ADMIN_SESSION_TOKEN","");expect(matchesAdminSession("configured")).toBe(false)
})
it("does not issue a session cookie for an omitted password with missing configuration",async()=>{
 const {POST}=await import("@/app/api/admin/auth/route")
 expect((await POST(new NextRequest("https://preview.example/api/admin/auth",{method:"POST",body:"{}"}))).status).toBe(401)
 expect(m.set).not.toHaveBeenCalled()
})
it("redirects both protected server layouts without configuration",async()=>{
 const [{default:admin},{default:dashboard}]=await Promise.all([import("@/app/admin/(protected)/layout"),import("@/app/dashboard/layout")])
 await expect(admin({children:null})).rejects.toThrow("redirect:/admin/login")
 await expect(dashboard({children:null})).rejects.toThrow("redirect:/admin/login")
})
it("requires explicit matching production runtime declarations",()=>{
 for(const env of [{},{VERCEL_ENV:"preview"},{VERCEL_ENV:"production",GEO_DEPLOYMENT_ENV:"staging"},{VERCEL_ENV:"development",GEO_DEPLOYMENT_ENV:"production"}])expect(productionDiagnosticsRuntime(env)).toBe(false)
 expect(productionDiagnosticsRuntime({VERCEL_ENV:"production"})).toBe(true)
 expect(productionDiagnosticsRuntime({GEO_DEPLOYMENT_ENV:"production"})).toBe(true)
})
