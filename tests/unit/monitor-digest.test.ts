import {afterEach,beforeEach,expect,it,vi} from "vitest"
import {geoReportJob} from "@/tests/fixtures/geo-report"
import {measuredSnapshot} from "@/tests/fixtures/measured-snapshot"
const m=vi.hoisted(()=>({jobs:vi.fn(),previous:vi.fn(),report:vi.fn(),send:vi.fn()}))
vi.mock("@trigger.dev/sdk/v3",()=>({schedules:{task:(value:unknown)=>value}}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findMany:m.jobs,findFirst:m.previous},report:{findUnique:m.report}}}))
vi.mock("resend",()=>({Resend:class{emails={send:m.send}}}))
import {monitorDigest} from "@/trigger/monitor-digest"
const run=()=>(monitorDigest as unknown as {run:()=>Promise<{sent:number}>}).run()
function job(id="latest",at="2026-11-27T00:00:00Z"){
 const base=geoReportJob()
 return{...base,id,completedAt:new Date(at),clientId:"client",subscriptionTier:"MONITOR_START",analysisSnapshot:{...base.analysisSnapshot,...measuredSnapshot(base.selectedPlatforms,base.generatedQueries)}}
}
beforeEach(()=>{vi.resetAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-28T00:00:00Z"));m.previous.mockResolvedValue(null);m.send.mockResolvedValue({data:{id:"mock"},error:null})})
afterEach(()=>vi.useRealTimers())
it("uses saved answers and canonical discovery instead of an incompatible raw legacy score",async()=>{
 const latest=job();m.jobs.mockResolvedValue([latest]);m.report.mockResolvedValue({...latest.report,overallScore:99})
 await run()
 const html=m.send.mock.calls[0][0].html
 expect(html).toContain('>50</span>');expect(html).not.toContain('>99</span>')
 expect(html).toContain("частота упоминаний");expect(html).toContain("не доля цитирований")
 expect(m.jobs.mock.calls[0][0].include.queryResults.select.response).toBe(true)
})
it("keeps partial and historical current panels N/A without platform warnings or invented dynamics",async()=>{
 const latest=job();latest.queryResults.shift();m.jobs.mockResolvedValue([latest]);m.report.mockResolvedValue({...latest.report,overallScore:99,visibilityScores:{CHATGPT:{score:1}}})
 await run();let html=m.send.mock.calls[0][0].html
 expect(html).toContain('>N/A</span>');expect(html).not.toContain("Требуют внимания");expect(html).not.toContain("Лучшая динамика")
 m.send.mockClear();m.jobs.mockResolvedValue([{...job(),analysisSnapshot:null}]);await run();html=m.send.mock.calls[0][0].html
 expect(html).toContain('>N/A</span>');expect(html).toContain("Исторический отчёт")
})
it("compares only canonical complete compatible independent audits and names the actual baseline date",async()=>{
 const latest=job(),previous=job("previous","2026-10-20T00:00:00Z")
 previous.queryResults=previous.queryResults.map(row=>({...row,response:"Other"}))
 previous.report.overallScore=88;m.jobs.mockResolvedValue([latest]);m.report.mockResolvedValue(latest.report);m.previous.mockResolvedValue(previous)
 await run();const html=m.send.mock.calls[0][0].html
 expect(html).toContain("↑ +50");expect(html).toContain("между сопоставимыми аудитами");expect(html).toContain("20.10.2026")
 expect(html).not.toContain("за 30 дней");expect(html).not.toContain("Был: 88")
})
it("suppresses dynamics when old saved answers are missing despite plausible legacy scores",async()=>{
 const latest=job(),previous=job("previous","2026-10-20T00:00:00Z");previous.queryResults.shift()
 m.jobs.mockResolvedValue([latest]);m.report.mockResolvedValue(latest.report);m.previous.mockResolvedValue(previous)
 await run();expect(m.send.mock.calls[0][0].html).not.toContain("между сопоставимыми аудитами")
})
it("keeps copied measurements visible but never dates a multi-hop baseline copy as an independent audit",async()=>{
 for(const copied of ["latest","previous"] as const){
  m.send.mockClear()
  const latest=job(),previous=job("original","2026-10-20T00:00:00Z")
  previous.queryResults=previous.queryResults.map(row=>({...row,response:"Other"}))
  // The missing intermediate itself copied the other measurement. Looking
  // only at direct IDs would falsely accept intermediate != original/latest.
  const target=copied==="latest"?latest:previous
  Object.assign(target.analysisSnapshot,{baselineSourceJobId:"missing-intermediate-copy"})
  m.jobs.mockResolvedValue([latest]);m.report.mockResolvedValue(latest.report);m.previous.mockResolvedValue(previous)
  await run()
  const html=m.send.mock.calls[0][0].html
  expect(html).toContain('>50</span>')
  expect(html).not.toContain("между сопоставимыми аудитами")
  expect(html).not.toContain("↑ +50")
  expect(html).not.toContain("Лучшая динамика")
 }
})
it("does not count a provider-rejected email as delivered",async()=>{
 const latest=job();m.jobs.mockResolvedValue([latest]);m.report.mockResolvedValue(latest.report);m.send.mockResolvedValue({data:null,error:{message:"rejected"}})
 expect((await run()).sent).toBe(0)
})
