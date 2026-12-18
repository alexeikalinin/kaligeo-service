import {afterEach,beforeEach,expect,it,vi} from "vitest"
const m=vi.hoisted(()=>({jobs:vi.fn(),cas:vi.fn(),agent:vi.fn(),snapshots:new Map<string,Record<string,unknown>>()}))
vi.mock("@trigger.dev/sdk/v3",()=>({schedules:{task:(value:unknown)=>value}}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findMany:m.jobs},$executeRaw:m.cas}}))
vi.mock("@/lib/agents/monitoring-agent",()=>({runMonitoringAgent:m.agent}))
import {monitoringTask} from "@/trigger/monitoring"
const run=()=>(monitoringTask as unknown as {run:()=>Promise<unknown>}).run()
const job=()=>({id:"job",companyName:"Brand",tier:"MONITOR_PRO",paidAt:new Date("2026-11-01T00:00:00Z"),subscriptionActiveUntil:new Date("2026-12-01T00:00:00Z"),recurringFrequency:"monthly",completedAt:new Date("2026-11-01T08:00:00Z"),followUpSentAt:new Date("2026-11-28T07:00:00Z"),analysisSnapshot:{sibling:{keep:true}}})
const result={alertLevel:"ok",coverage:1,panelBaselineRate:0.5,panelCurrentRate:0.5,summary:"complete fixture"}
beforeEach(()=>{
 vi.resetAllMocks();m.snapshots.clear();vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-28T08:00:00Z"))
 m.agent.mockResolvedValue(result)
 m.jobs.mockImplementation(async()=>[{...job(),analysisSnapshot:structuredClone(m.snapshots.get("job")??job().analysisSnapshot)}])
 m.cas.mockImplementation(async(strings:TemplateStringsArray,...values:unknown[])=>{
  const sql=strings.join("?"),id=String(values[1]),record=JSON.parse(String(values[0])),expected=JSON.parse(String(values.at(-1)))
  expect(sql).toContain("jsonb_set");expect(sql).not.toContain("followUpSentAt")
  if(sql.includes("status='COMPLETED'")){expect(sql).toContain('"recurringFrequency"');expect(sql).toContain('"completedAt"')}
  const snapshot:Record<string,unknown>=m.snapshots.get(id)??structuredClone(job().analysisSnapshot)
  if(JSON.stringify(snapshot.monitoringCadence??null)!==JSON.stringify(expected))return 0
  m.snapshots.set(id,{...snapshot,monitoringCadence:record});return 1
 })
})
afterEach(()=>vi.useRealTimers())
it("claims independently of recent follow-up mail, preserves sibling JSON and uses fresh cycle keys in the next paid period",async()=>{
 await run();const first=m.agent.mock.calls[0][1]
 expect(first).toMatch(/^cadence:/)
 expect(m.snapshots.get("job")).toMatchObject({sibling:{keep:true},monitoringCadence:{state:"completed",lastSuccessfulAt:"2026-11-28T08:00:00.000Z"}})
 vi.setSystemTime(new Date("2026-11-29T08:00:00Z"));await run();expect(m.agent).toHaveBeenCalledTimes(1)
 m.jobs.mockResolvedValue([{...job(),id:"renewal",paidAt:new Date("2026-12-01T00:00:00Z"),subscriptionActiveUntil:new Date("2026-12-31T00:00:00Z"),completedAt:new Date("2026-12-02T00:00:00Z")}]);vi.setSystemTime(new Date("2026-12-17T08:00:00Z"));await run();expect(m.agent).toHaveBeenCalledTimes(2);expect(m.agent.mock.calls[1][1]).not.toBe(first)
})
it.each(["partial","failed"])("cools down a %s attempt without a successful measurement timestamp",async outcome=>{
 if(outcome==="failed")m.agent.mockRejectedValue(Error("fixture failure"));else m.agent.mockResolvedValue({...result,alertLevel:"insufficient_data",coverage:0.5,panelCurrentRate:null})
 await run();expect(m.snapshots.get("job")).toMatchObject({monitoringCadence:{state:outcome,lastSuccessfulAt:null}})
 vi.setSystemTime(new Date("2026-11-29T08:00:00Z"));await run();expect(m.agent).toHaveBeenCalledTimes(1)
})
it("allows only the CAS winner to call the agent when two schedulers read the same snapshot",async()=>{
 await Promise.all([run(),run()]);expect(m.agent).toHaveBeenCalledTimes(1)
 expect(m.snapshots.get("job")).toMatchObject({sibling:{keep:true},monitoringCadence:{state:"completed"}})
})
it("does not call providers after a lost claim or overwrite a changed attempt at finalization",async()=>{
 m.cas.mockResolvedValueOnce(0);await run();expect(m.agent).not.toHaveBeenCalled()
 m.agent.mockImplementation(async()=>{m.snapshots.set("job",{sibling:{keep:true},monitoringCadence:{version:"operator-change"}});return result})
 await run();expect(m.agent).toHaveBeenCalledTimes(1);expect(m.snapshots.get("job")).toMatchObject({monitoringCadence:{version:"operator-change"}})
})

it.each(["BASIC","STANDARD","ADVANCED","unknown"])("does not buy an extra short probe for a recurring full-audit tier %s",async tier=>{
 m.jobs.mockResolvedValue([{...job(),tier}])
 await run()
 expect(m.agent).not.toHaveBeenCalled();expect(m.cas).not.toHaveBeenCalled()
 const query=m.jobs.mock.calls[0][0]
 expect(query.where.tier.in).toEqual(["MONITOR_START","MONITOR_PRO","MONITOR_AGENT"])
})
it.each(["MONITOR_START","MONITOR_PRO","MONITOR_AGENT"])("retains the internal probe for the entitled tier %s",async tier=>{
 m.jobs.mockResolvedValue([{...job(),tier}])
 await run();expect(m.agent).toHaveBeenCalledTimes(1)
})

it.each([null,new Date("2026-11-27T08:00:00Z"),new Date("2026-11-28T08:00:00Z"),new Date("invalid")])("does not claim or buy probes without a current paid period (%s)",async subscriptionActiveUntil=>{
 m.jobs.mockResolvedValue([{...job(),subscriptionActiveUntil}])
 await run();expect(m.agent).not.toHaveBeenCalled();expect(m.cas).not.toHaveBeenCalled()
 const query=m.jobs.mock.calls[0][0]
 expect(query.where.subscriptionActiveUntil.gt).toEqual(new Date("2026-11-28T08:00:00Z"))
 expect(query.select.subscriptionActiveUntil).toBe(true)
})
it("honours an already-paid future period even if cancellation has stopped renewal",async()=>{
 m.jobs.mockResolvedValue([{...job(),subscriptionStatus:"CANCELLED",subscriptionActiveUntil:new Date("2026-11-29T08:00:00Z")}])
 await run();expect(m.agent).toHaveBeenCalledTimes(1)
 expect(m.jobs.mock.calls[0][0].where.subscription).toBeUndefined()
})

it("does not run unsupported weekly subscription probes or a period with no payment anchor",async()=>{
 for(const patch of [{recurringFrequency:"weekly"},{paidAt:null},{paidAt:new Date("invalid")},{paidAt:new Date("2027-01-01T00:00:00Z")}]){
  m.jobs.mockResolvedValue([{...job(),...patch}]);await run()
 }
 expect(m.agent).not.toHaveBeenCalled();expect(m.cas).not.toHaveBeenCalled()
})
