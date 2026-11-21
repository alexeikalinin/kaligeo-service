import { measuredSnapshot } from "@/tests/fixtures/measured-snapshot"
import { expect, it } from "vitest"
import { readJournal, createTask, updateTask, createTaskSchema } from "@/lib/implementation/journal"
import { assessImplementation, implementationBaselineFingerprint } from "@/lib/implementation/verification"
import type { TechnicalSiteAudit } from "@/lib/analysis/technical-site-audit"
const at="2026-11-20T10:00:00.000Z"
const audit={version:"technical-site-v1",pages:[{url:"https://brand.test/a",checkedAt:"2026-11-19T00:00:00Z",findings:[{id:"http",status:"fail",evidence:"HTTP 404",action:"Fix status"}]}]} as TechnicalSiteAudit
const input=createTaskSchema.parse({operation:"create",revision:0,url:"https://brand.test/a",findingId:"http",owner:"Editor",dueAt:null,expectedMetric:"mentionRate",platform:"CHATGPT",effort:"low"})
function journal(){return createTask(readJournal(null),input,audit,"admin",new Date(at))}
const baseline={id:"b",clientId:"c",clientEmail:"e",websiteUrl:"https://brand.test",market:"ru",status:"COMPLETED",generatedQueries:["q"],selectedPlatforms:["CHATGPT"],analysisSnapshot:{...measuredSnapshot(["CHATGPT"],["q"]),entityMeasurementVersion:"e",methodologyVersion:"m"},report:{visibilityScores:{CHATGPT:{mentionCount:1,totalQueries:4}}},queryResults:[{platform:"CHATGPT",createdAt:new Date("2026-11-19T00:00:00Z")}]}
function implemented(){const j=journal();j.tasks[0].baselineFingerprint=implementationBaselineFingerprint(baseline);return updateTask(j,{operation:"update",revision:1,taskId:j.tasks[0].id,status:"implemented",note:"Changed page"},"admin",new Date(at)).tasks[0]}
it("retains source evidence and append-only events",()=>{
 const j=journal(),next=updateTask(j,{operation:"update",revision:1,taskId:j.tasks[0].id,status:"in_progress",note:"Assigned"},"admin")
 expect(next.events).toHaveLength(2);expect(j.events).toHaveLength(1)
 expect(next.tasks[0].evidence.quote).toBe("HTTP 404")
 expect(()=>createTask(j,input,audit,"admin")).toThrow("already")
})
it("does not create tasks from unknown findings or absent evidence",()=>{
 expect(()=>createTask(readJournal(null),{...input,findingId:"missing"},audit,"admin")).toThrow("confirmed")
})
it("records observable comparable change without claiming causal improvement",()=>{
 const r=assessImplementation(implemented(),baseline,{...baseline,id:"f",report:{visibilityScores:{CHATGPT:{mentionCount:2,totalQueries:4}}},queryResults:[{platform:"CHATGPT",createdAt:new Date("2026-11-21T00:00:00Z")}]})
 expect(r.delta).toBe(25);expect(r.conclusion).toContain("не доказан")
})
it("rejects copied, mismatched-owner and pre-implementation follow-ups",()=>{
 const task=implemented()
 expect(()=>assessImplementation(task,baseline,{...baseline,clientId:"other"})).toThrow("ownership")
 expect(()=>assessImplementation(task,baseline,{...baseline,id:"copy",analysisSnapshot:{...baseline.analysisSnapshot,baselineSourceJobId:"b"}})).toThrow("reuse")
 expect(()=>assessImplementation(task,baseline,{...baseline,id:"f"})).toThrow("after")
 expect(()=>assessImplementation(task,{...baseline,report:{visibilityScores:{}}},{...baseline,id:"f"})).toThrow("baseline was changed")
})
it("allows a fresh technical recheck but does not call it AI uplift",()=>{
 const task={...implemented(),expectedMetric:"technicalRecheck" as const}
 const follow={...baseline,analysisSnapshot:{technicalAudit:{...audit,pages:[{...audit.pages[0],checkedAt:"2026-11-21T00:00:00Z",findings:[{...audit.pages[0].findings[0],status:"pass"}]}]}}}
 const result=assessImplementation(task,baseline,follow)
 expect(result.after).toBe("pass");expect(result.delta).toBeNull()
 expect(result.conclusion).toContain("не установлено")
})
it("reopening clears current verification and implementation time while retaining history",()=>{
 const j=journal();j.tasks[0]=implemented()
 const next=updateTask(j,{operation:"update",revision:j.revision,taskId:j.tasks[0].id,status:"planned",note:"Reopened"},"admin")
 expect(next.tasks[0].implementedAt).toBeNull();expect(next.tasks[0].verification).toBeUndefined()
})
