import { expect, it } from "vitest"
import { monitoringPanel } from "@/lib/analysis/monitoring-panel"
import type { QuestionCard } from "@/lib/questions/question-cards"
const card=(query:string,entityId:string)=>({query,entityId,audienceId:"a",need:"choice",intent:"choice",decision:"accept",mentionRule:{metric:"company",names:[entityId]}} as QuestionCard)
it("covers all approved groups before filling the bounded panel",()=>{
 const p=monitoringPanel([card("q1","a"),card("q2","a"),card("q3","a"),card("q4","b"),card("q5","b")],3)!
 expect(p.groups).toBe(2);expect(p.cards.map(c=>c.entityId)).toEqual(["a","b","a"])
 expect(p.hash).toBe(monitoringPanel([...p.cards],3)?.hash)
})
it("refuses to silently omit groups or count duplicate questions",()=>{
 expect(monitoringPanel([card("q1","a"),card("q2","b")],1)).toBeNull()
 expect(monitoringPanel([card("q1","a"),card("q1","a")])).toBeNull()
})

it("does not collapse separate approved needs into one short-panel stratum",()=>{
 const a=card("q1","a"),b={...card("q2","a"),need:"delivery"}
 expect(monitoringPanel([a,b],1)).toBeNull()
 expect(monitoringPanel([a,b],2)?.groups).toBe(2)
})
it("binds rules and semantic group annotations into the run hash and rejects invalid limits",()=>{
 const a=card("q1","a"),hash=monitoringPanel([a])!.hash
 for(const changed of [{...a,need:"other"},{...a,measurementIntent:"comparison" as const},{...a,mentionRule:{...a.mentionRule,metric:"seller" as const}}])expect(monitoringPanel([changed])!.hash).not.toBe(hash)
 for(const limit of [0,-1,1.5,NaN,Infinity,21])expect(monitoringPanel([a],limit)).toBeNull()
 expect(monitoringPanel([{...a,need:""}])).toBeNull()
})

import { approvedMonitoringPanel } from "@/lib/analysis/monitoring-panel"
import { coverageJob, plannedCoverage, coverageReview } from "@/tests/fixtures/panel-coverage"
import { coverageScope, applyCoverageOperation } from "@/lib/coverage/journal"
function approvedFixture(){
 const job=coverageJob(),scope=coverageScope(job.analysisSnapshot,job.generatedQueries)
 let registry=plannedCoverage()
 registry=applyCoverageOperation(registry,{operation:"assign-question",revision:registry.revision,groupId:"delivery",query:job.generatedQueries[0],quote:job.generatedQueries[0],...coverageReview},scope,"operator")
 registry=applyCoverageOperation(registry,{operation:"assign-question",revision:registry.revision,groupId:"price",query:job.generatedQueries[1],quote:job.generatedQueries[1],...coverageReview},scope,"operator")
 return{...job,analysisSnapshot:{...job.analysisSnapshot,panelCoverage:registry}}
}
it("authorizes the bounded panel only from current operator groups including needs/intent/geography",()=>{
 const job=approvedFixture(),panel=approvedMonitoringPanel(job.analysisSnapshot,job.generatedQueries)!
 expect(panel.groups).toBe(2)
 expect(panel.cards.map(card=>card.query)).toEqual(job.generatedQueries)
 expect(panel.coveragePlanHash).toBe(job.analysisSnapshot.panelCoverage.plans[0].hash)
 expect(approvedMonitoringPanel(job.analysisSnapshot,job.generatedQueries,1)).toBeNull()
 expect(approvedMonitoringPanel(job.analysisSnapshot,[...job.generatedQueries,"new"])).toBeNull()
})
it("invalidates short-wave authorization on approval, assignment, scope and geography drift",()=>{
 for(const change of [
  (job:ReturnType<typeof approvedFixture>)=>{job.analysisSnapshot.businessMapReview.hash="changed"},
  (job:ReturnType<typeof approvedFixture>)=>{job.analysisSnapshot.questionReview.state="pending"},
  (job:ReturnType<typeof approvedFixture>)=>{job.analysisSnapshot.panelCoverage.plans[0].hash="changed"},
  (job:ReturnType<typeof approvedFixture>)=>{job.analysisSnapshot.panelCoverage.assignments[0].groupId="other"},
  (job:ReturnType<typeof approvedFixture>)=>{job.analysisSnapshot.panelCoverage.revocations.push({assignmentId:job.analysisSnapshot.panelCoverage.assignments[0].id,eventId:"revocation"})},
  (job:ReturnType<typeof approvedFixture>)=>{job.analysisSnapshot.businessMap.geography[0].confidence="uncertain"},
 ]){
  const job=approvedFixture();change(job)
  expect(approvedMonitoringPanel(job.analysisSnapshot,job.generatedQueries)).toBeNull()
 }
 const job=approvedFixture()
 expect(approvedMonitoringPanel({...job.analysisSnapshot,panelCoverage:undefined},job.generatedQueries)).toBeNull()
})
