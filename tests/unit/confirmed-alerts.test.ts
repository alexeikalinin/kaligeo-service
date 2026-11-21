import { measuredSnapshot } from "@/tests/fixtures/measured-snapshot"
import { beforeEach, expect, it, vi } from "vitest"
const m=vi.hoisted(()=>({jobs:vi.fn(),report:vi.fn(),save:vi.fn(),send:vi.fn(),notify:vi.fn()}))
vi.mock("@trigger.dev/sdk/v3",()=>({schedules:{task:(v:unknown)=>v}}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findMany:m.jobs},report:{findUnique:m.report},$executeRaw:m.save}}))
vi.mock("resend",()=>({Resend:class{emails={send:m.send}}}))
vi.mock("@/lib/notify",()=>({notifyScoreDrop:m.notify}))
import { monitoringAlerts } from "@/trigger/monitoring-alerts"
const job=(id:string,day:number,score:number)=>({id,clientId:"c",clientEmail:"test@example.test",websiteUrl:"https://brand.test",market:"ru",companyName:"Brand",subscriptionTier:"MONITOR_START",generatedQueries:["q"],selectedPlatforms:["CHATGPT"],analysisSnapshot:{entityMeasurementVersion:"e",methodologyVersion:"m",...measuredSnapshot()},completedAt:new Date(Date.UTC(2026,10,day)),report:{overallScore:score}})
const run=()=>(monitoringAlerts as unknown as {run:()=>Promise<unknown>}).run()
beforeEach(()=>{vi.resetAllMocks();m.report.mockResolvedValue({overallScore:0});m.save.mockResolvedValue(1);m.send.mockResolvedValue({data:{id:"mock"},error:null});m.notify.mockResolvedValue(undefined)})
it("does not notify on one unconfirmed drop",async()=>{
 m.jobs.mockResolvedValueOnce([job("c",20,0)]).mockResolvedValueOnce([job("a",18,40)])
 await run();expect(m.send).not.toHaveBeenCalled();expect(m.notify).not.toHaveBeenCalled()
})
it("only sends a mocked notification after a separate confirmation and records its identity",async()=>{
 m.jobs.mockResolvedValueOnce([job("c",20,0)]).mockResolvedValueOnce([job("a",18,40),job("b",19,10)])
 await run();expect(m.send).toHaveBeenCalledTimes(1);expect(m.save).toHaveBeenCalledTimes(1)
 expect(m.send.mock.calls[0][0].html).toContain("статистическая значимость")
})
it("does not resend a previously recorded confirmation",async()=>{
 const latest=job("c",20,0)
 m.jobs.mockResolvedValueOnce([{...latest,analysisSnapshot:{...latest.analysisSnapshot,confirmedDropNotification:"a:b:c"}}]).mockResolvedValueOnce([job("a",18,40),job("b",19,10)])
 await run();expect(m.send).not.toHaveBeenCalled()
})
it("does not send a confirmed decline when the provider model changed",async()=>{
 const latest=job("c",20,0)
 latest.analysisSnapshot.modelIdentity.platforms[0].models=["different-provider-model"]
 m.jobs.mockResolvedValueOnce([latest]).mockResolvedValueOnce([job("a",18,40),job("b",19,10)])
 await run();expect(m.send).not.toHaveBeenCalled();expect(m.notify).not.toHaveBeenCalled()
})
