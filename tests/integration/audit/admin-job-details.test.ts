import {beforeEach,expect,it,vi} from "vitest"
import {NextRequest} from "next/server"
const state=vi.hoisted(()=>({cookie:"admin",find:vi.fn(),answers:vi.fn()}))
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:state.cookie})})}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUnique:state.find},queryResult:{findMany:state.answers}}}))
import {GET} from "@/app/api/admin/jobs/[id]/route"
const read=()=>GET(new NextRequest("https://app.kaligeo.by/api/admin/jobs/job"),{params:Promise.resolve({id:"job"})})
beforeEach(()=>{vi.stubEnv("ADMIN_SESSION_TOKEN","admin");state.cookie="admin";state.find.mockReset();state.answers.mockReset();vi.stubEnv("ASPECT_SENTIMENT_ENABLED","");vi.stubEnv("FACTUAL_AUDIT_ENABLED","")})
it("requires administrator authentication before querying a job",async()=>{state.cookie="other";expect((await read()).status).toBe(401);expect(state.find).not.toHaveBeenCalled()})
it("does not authorize an absent admin secret",async()=>{vi.stubEnv("ADMIN_SESSION_TOKEN","");state.cookie="";expect((await read()).status).toBe(401)})
it("links completed reports through a protected route without exposing a report token",async()=>{state.find.mockResolvedValue({id:"job",status:"COMPLETED",report:{id:"report"}});const response=await read();expect(response.headers.get("cache-control")).toBe("private, no-store");expect(await response.json()).toMatchObject({reportUrl:"/admin/jobs/job/report"});expect(state.find.mock.calls[0][0].select.reportToken).toBeUndefined()})
it("does not offer a report for unfinished jobs",async()=>{state.find.mockResolvedValue({id:"job",status:"ANALYZING",report:null});expect((await (await read()).json()).reportUrl).toBeNull()})

it("keeps aspect diagnostics opt-in without reading private answers",async()=>{state.find.mockResolvedValue({id:"job",status:"COMPLETED",analysisSnapshot:{aspectSentimentMetrics:{publicMetric:99,entries:[{secret:"stale"}]}},report:null});const body=await(await read()).json();expect(body.aspectUi).toBeUndefined();expect(state.answers).not.toHaveBeenCalled();expect(JSON.stringify(body)).not.toContain("stale")})
it("recomputes enabled diagnostics and never serves a saved score",async()=>{vi.stubEnv("ASPECT_SENTIMENT_ENABLED","true");state.answers.mockResolvedValue([]);state.find.mockResolvedValue({id:"job",status:"COMPLETED",generatedQueries:[],selectedPlatforms:[],competitors:[],analysisSnapshot:{aspectSentimentMetrics:{publicMetric:99,entries:[{secret:"stale"}]}},report:null});const body=await(await read()).json();expect(state.answers).toHaveBeenCalledOnce();expect(body.aspectUi).toMatchObject({state:"unavailable",publicMetric:null,entries:[]});expect(JSON.stringify(body)).not.toContain("stale")})
