import { geoReportJob } from "@/tests/fixtures/geo-report"
import { measuredSnapshot } from "@/tests/fixtures/measured-snapshot"
import { beforeEach, expect, it, vi } from "vitest"
const m=vi.hoisted(()=>({jobs:vi.fn(),report:vi.fn(),save:vi.fn(),send:vi.fn(),notify:vi.fn()}))
vi.mock("@trigger.dev/sdk/v3",()=>({schedules:{task:(v:unknown)=>v}}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findMany:m.jobs},report:{findUnique:m.report},$executeRaw:m.save}}))
vi.mock("resend",()=>({Resend:class{emails={send:m.send}}}))
vi.mock("@/lib/notify",()=>({notifyScoreDrop:m.notify}))
import { monitoringAlerts } from "@/trigger/monitoring-alerts"
const job=(id:string,day:number,score:number)=>{
 const base=geoReportJob()
 let index=0
 return{...base,id,clientId:"c",clientEmail:"test@example.test",subscriptionTier:"MONITOR_START",analysisSnapshot:{...base.analysisSnapshot,...measuredSnapshot(base.selectedPlatforms,base.generatedQueries)},completedAt:new Date(Date.UTC(2026,10,day)),queryResults:base.queryResults.map(row=>({...row,response:index++<Math.floor(score/25)?"Brand":"Other"})),report:{overallScore:score}}
}
const run=()=>(monitoringAlerts as unknown as {run:()=>Promise<unknown>}).run()
beforeEach(()=>{vi.resetAllMocks();m.report.mockResolvedValue({overallScore:0});m.save.mockResolvedValue(1);m.send.mockResolvedValue({data:{id:"mock"},error:null});m.notify.mockResolvedValue(undefined)})
it("does not notify on one unconfirmed drop",async()=>{
 m.jobs.mockResolvedValueOnce([job("c",20,0)]).mockResolvedValueOnce([job("a",18,40)])
 await run();expect(m.send).not.toHaveBeenCalled();expect(m.notify).not.toHaveBeenCalled()
})
it("only sends a mocked notification after a separate confirmation and records its identity",async()=>{
 m.jobs.mockResolvedValueOnce([job("c",20,0)]).mockResolvedValueOnce([job("a",18,40),job("b",19,10)])
 await run();expect(m.send).toHaveBeenCalledTimes(1);expect(m.save).toHaveBeenCalledTimes(2)
 expect(m.send.mock.calls[0][1]).toMatchObject({idempotencyKey:expect.stringMatching(/^geo-confirmed-drop\/[a-f0-9]{64}$/)})
 expect(m.send.mock.calls[0][0].html).toContain("статистическая значимость")
 expect(m.send.mock.calls[0][0].subject).toContain("25 → 0 (-25)")
})
it("continues other clients after one rejected delivery then requests a bounded task retry",async()=>{
 const first=job("c",20,0)
 const second={...job("z",20,0),clientId:"second-client",clientEmail:"second@example.test"}
 const secondHistory=[job("x",18,40),job("y",19,10)].map(j=>({...j,clientId:second.clientId,clientEmail:second.clientEmail}))
 m.jobs.mockResolvedValueOnce([first,second]).mockResolvedValueOnce([job("a",18,40),job("b",19,10)]).mockResolvedValueOnce(secondHistory)
 m.send.mockResolvedValueOnce({data:null,error:{message:"recipient rejected"}})
 await expect(run()).rejects.toThrow("1 job(s); bounded idempotent retry")
 expect(m.send).toHaveBeenCalledTimes(2)
 expect(m.send.mock.calls.map(call=>call[0].to)).toEqual([first.clientEmail,second.clientEmail])
 const finalPatches=m.save.mock.calls.filter(call=>(call[0] as TemplateStringsArray).join(" ").includes("||")).map(call=>JSON.parse(String(call[1])))
 expect(finalPatches[0]).toMatchObject({confirmedDropDelivery:{status:"retryable"}})
 expect(finalPatches[1]).toMatchObject({confirmedDropNotification:"x:y:z",confirmedDropDelivery:{status:"sent"}})
 expect(m.notify).toHaveBeenCalledTimes(1)
 expect(m.notify.mock.calls[0][0].email).toBe(second.clientEmail)
})

/** Simulates atomic snapshot equality/token guards, not a production database. */
function deliveryStore(){
 const latest=job("c",20,0)
 let snapshot:Record<string,unknown>=structuredClone(latest.analysisSnapshot)
 m.jobs.mockImplementation(async({where}:{where:{completedAt?:unknown}})=>where.completedAt?[job("a",18,40),job("b",19,10)]:[{...latest,analysisSnapshot:structuredClone(snapshot)}])
 m.save.mockImplementation(async(sql:TemplateStringsArray,...values:unknown[])=>{
  const query=sql.join(" ")
  if(query.includes("'{confirmedDropDelivery}'")){
   if(JSON.stringify(snapshot)!==String(values.at(-1)))return 0
   snapshot={...snapshot,confirmedDropDelivery:JSON.parse(String(values[0]))};return 1
  }
  const prior=snapshot.confirmedDropDelivery as {token?:string;status?:string}|undefined
  if(prior?.token!==values[2]||prior.status!=="sending")return 0
  snapshot={...snapshot,...JSON.parse(String(values[0]))};return 1
 })
 return{get:()=>snapshot,set:(value:Record<string,unknown>)=>{snapshot=value}}
}
it("lets one concurrent runner claim delivery and retains sibling snapshot data",async()=>{
 const store=deliveryStore();store.set({...store.get(),sibling:{keep:true}})
 let release:(value:unknown)=>void=()=>{}
 m.send.mockImplementation(()=>new Promise(resolve=>{release=resolve}))
 const first=run(),second=run()
 await vi.waitFor(()=>expect(m.send).toHaveBeenCalledTimes(1))
 release({data:{id:"accepted"},error:null});await Promise.all([first,second])
 expect(store.get()).toMatchObject({confirmedDropNotification:"a:b:c",confirmedDropDelivery:{status:"sent"},sibling:{keep:true}})
 expect(m.notify).toHaveBeenCalledTimes(1)
 await run();expect(m.send).toHaveBeenCalledTimes(1)
})
it("retries sender errors with the same provider key and preserves attempt history",async()=>{
 const store=deliveryStore()
 m.send.mockResolvedValueOnce({error:{message:"rejected"},data:null})
 await expect(run()).rejects.toThrow("bounded idempotent retry")
 expect(store.get()).toMatchObject({confirmedDropDelivery:{status:"retryable"}})
 expect(store.get()).not.toHaveProperty("confirmedDropNotification")
 expect(m.notify).not.toHaveBeenCalled()
 await run()
 expect(m.send.mock.calls[1][1]).toEqual(m.send.mock.calls[0][1])
 expect(store.get()).toMatchObject({confirmedDropNotification:"a:b:c",confirmedDropDelivery:{status:"sent",events:[expect.objectContaining({type:"claimed"}),expect.objectContaining({type:"delivery-error"}),expect.objectContaining({type:"claimed"}),expect.objectContaining({type:"accepted"})]}})
})
it("does not acquire a new key after an ambiguous delivery's retry window expires",async()=>{
 const store=deliveryStore();m.send.mockRejectedValueOnce(Error("transport outcome unknown"))
 await expect(run()).rejects.toThrow("bounded idempotent retry")
 const snapshot=store.get(),delivery=snapshot.confirmedDropDelivery as Record<string,unknown>
 store.set({...snapshot,confirmedDropDelivery:{...delivery,retryUntil:new Date(Date.now()-1000).toISOString()}})
 await run();expect(m.send).toHaveBeenCalledTimes(1)
 expect(store.get()).toMatchObject({confirmedDropDelivery:{status:"needs-review"}})
})
it("waits for an active sending lease and recovers only with the same message/key after lease expiry",async()=>{
 const store=deliveryStore();m.send.mockRejectedValueOnce(Error("ambiguous timeout"))
 await expect(run()).rejects.toThrow("bounded idempotent retry")
 const snapshot=store.get(),delivery=snapshot.confirmedDropDelivery as Record<string,unknown>
 store.set({...snapshot,confirmedDropDelivery:{...delivery,status:"sending",leaseUntil:new Date(Date.now()+60_000).toISOString()}})
 await run();expect(m.send).toHaveBeenCalledTimes(1)
 store.set({...snapshot,confirmedDropDelivery:{...delivery,status:"sending",leaseUntil:new Date(Date.now()-1000).toISOString()}})
 await run();expect(m.send).toHaveBeenCalledTimes(2)
 expect(m.send.mock.calls[1][1]).toEqual(m.send.mock.calls[0][1])
 expect(store.get()).toMatchObject({confirmedDropNotification:"a:b:c"})
})
it("keeps the same key after provider acceptance but lost sent-marker persistence",async()=>{
 const store=deliveryStore(),save=m.save.getMockImplementation()!
 let failed=false
 m.save.mockImplementation(async(...args:unknown[])=>{if(!failed&&String((args[0] as TemplateStringsArray).join(" ")).includes("||")){failed=true;throw Error("simulated DB interruption")};return save(...args)})
 await expect(run()).rejects.toThrow("bounded idempotent retry")
 expect(store.get()).not.toHaveProperty("confirmedDropNotification")
 await run()
 expect(m.send).toHaveBeenCalledTimes(2)
 expect(m.send.mock.calls[1][1]).toEqual(m.send.mock.calls[0][1])
 expect(store.get()).toMatchObject({confirmedDropNotification:"a:b:c"})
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
it("never confirms a legacy-score decline when actual discovery mention rates are unchanged",async()=>{
 const latest=job("c",20,0),baseline=job("a",18,0),first=job("b",19,0)
 baseline.report.overallScore=90;first.report.overallScore=50
 m.jobs.mockResolvedValueOnce([latest]).mockResolvedValueOnce([baseline,first])
 await run();expect(m.send).not.toHaveBeenCalled();expect(m.notify).not.toHaveBeenCalled()
})
it("suppresses alerts when a latest or confirmation baseline panel is incomplete",async()=>{
 const latest=job("c",20,0);latest.queryResults.shift()
 m.jobs.mockResolvedValueOnce([latest]).mockResolvedValueOnce([job("a",18,40),job("b",19,10)])
 await run();expect(m.send).not.toHaveBeenCalled()
 const first=job("b",19,10);first.queryResults.shift()
 m.jobs.mockResolvedValueOnce([job("c",20,0)]).mockResolvedValueOnce([job("a",18,40),first])
 await run();expect(m.send).not.toHaveBeenCalled();expect(m.save).not.toHaveBeenCalled()
})
