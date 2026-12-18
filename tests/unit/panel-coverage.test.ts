import { questionHash } from "@/lib/questions/review"
import { mapHash } from "@/lib/questions/business-map"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach,expect,it,vi } from "vitest"
import { coverageJob,coverageGroups,coverageCards,coverageReview,plannedCoverage } from "@/tests/fixtures/panel-coverage"
import { applyCoverageOperation,coverageScope,coverageCardsHash,readPanelCoverage } from "@/lib/coverage/journal"
import { panelCoverageSummary,panelCoverageNotes } from "@/lib/analysis/panel-coverage"
import { PanelCoverageSummary } from "@/components/report/PanelCoverageSummary"
afterEach(()=>vi.unstubAllGlobals())
it("shows every approved requirement as a gap before explicit question review",()=>{
 const j=coverageJob(),audit=plannedCoverage(),s=panelCoverageSummary({...j.analysisSnapshot,panelCoverage:audit},j.generatedQueries)
 expect(s.state).toBe("gaps");expect(s.coveredGroups).toBe(0);expect(s.groups.map(g=>g.questionCount)).toEqual([0,0])
 expect(s.dimensions.find(d=>d.dimension==="geography")?.missing).toEqual(["Минск"])
 expect(panelCoverageNotes({...j.analysisSnapshot,panelCoverage:audit},j.generatedQueries).join(" ")).toContain("Пробел:")
})
it("counts only explicit attested mappings and shows the exact selected question evidence",()=>{
 const j=coverageJob(),scope=coverageScope(j.analysisSnapshot,j.generatedQueries)
 let audit=plannedCoverage()
 audit=applyCoverageOperation(audit,{operation:"assign-question",revision:audit.revision,groupId:"delivery",query:coverageCards[0].query,quote:"доставку букета в Минске",...coverageReview},scope,"admin")
 const partial=panelCoverageSummary({...j.analysisSnapshot,panelCoverage:audit},j.generatedQueries)
 expect(partial.coveredGroups).toBe(1);expect(partial.groupCoverage).toBe(50);expect(partial.groups[1].status).toBe("gap")
 audit=applyCoverageOperation(audit,{operation:"assign-question",revision:audit.revision,groupId:"price",query:coverageCards[1].query,quote:coverageCards[1].query,...coverageReview},scope,"admin")
 const complete=panelCoverageSummary({...j.analysisSnapshot,panelCoverage:audit},j.generatedQueries)
 expect(complete.state).toBe("covered");expect(complete.groupCoverage).toBe(100)
 expect(complete.assignedQuestions).toBe(2);expect(complete.groups[0].questions[0].quote).toBe("доставку букета в Минске")
})
it("does not invent geographic coverage when geography is not established",()=>{
 const j=coverageJob();j.analysisSnapshot.businessMap.geography=[]
 j.analysisSnapshot.businessMapReview.hash=mapHash(j.analysisSnapshot.businessMap)
 const scope=coverageScope(j.analysisSnapshot,j.generatedQueries)
 const audit=applyCoverageOperation({...plannedCoverage(),businessMapHash:scope.businessMapHash,cardsHash:scope.cardsHash,plans:[],revision:0},{operation:"set-plan",revision:0,groups:coverageGroups.map(g=>({...g,geographyName:null})),...coverageReview},scope,"admin")
 let next=audit
 for(const [i,c] of coverageCards.entries())next=applyCoverageOperation(next,{operation:"assign-question",revision:next.revision,groupId:coverageGroups[i].id,query:c.query,quote:c.query,...coverageReview},scope,"admin")
 const s=panelCoverageSummary({...j.analysisSnapshot,panelCoverage:next},j.generatedQueries)
 expect(s.state).toBe("unknown");expect(s.dimensions.find(d=>d.dimension==="geography")?.state).toBe("unknown")
})
it("rejects fabricated quotes, conflicting target/intent and duplicate assignments",()=>{
 const j=coverageJob(),scope=coverageScope(j.analysisSnapshot,j.generatedQueries),audit=plannedCoverage()
 const input={operation:"assign-question" as const,revision:audit.revision,groupId:"delivery",query:coverageCards[0].query,quote:"fabricated",...coverageReview}
 expect(()=>applyCoverageOperation(audit,input,scope,"admin")).toThrow("exact question")
 expect(()=>applyCoverageOperation(audit,{...input,query:coverageCards[1].query,quote:coverageCards[1].query},scope,"admin")).toThrow("intent")
 const assigned=applyCoverageOperation(audit,{...input,quote:coverageCards[0].query},scope,"admin")
 expect(()=>applyCoverageOperation(assigned,{...input,revision:assigned.revision,quote:coverageCards[0].query},scope,"admin")).toThrow("already assigned")
})
it("binds coverage to the entire reviewed card and invalidates stale approval or changed scope",()=>{
 const j=coverageJob(),audit=plannedCoverage()
 const original=coverageCardsHash(j.generatedQueries,j.analysisSnapshot.questionCards)
 j.analysisSnapshot.questionCards[0].need="new classification"
 expect(coverageCardsHash(j.generatedQueries,j.analysisSnapshot.questionCards)).not.toBe(original)
 expect(panelCoverageSummary({...j.analysisSnapshot,panelCoverage:audit},j.generatedQueries).state).toBe("stale")
 const stale=coverageJob();stale.analysisSnapshot.questionReview.state="pending"
 expect(panelCoverageSummary({...stale.analysisSnapshot,panelCoverage:audit},stale.generatedQueries).state).toBe("stale")
})
it("does not silently leave approved map needs out of the requirement set",()=>{
 const j=coverageJob(),scope=coverageScope(j.analysisSnapshot,j.generatedQueries)
 expect(()=>applyCoverageOperation({...plannedCoverage(),plans:[],revision:0},{operation:"set-plan",revision:0,groups:[coverageGroups[0]],...coverageReview},scope,"admin")).toThrow("every approved audience need")
})
it("revokes assignments without deleting their audit trail",()=>{
 const j=coverageJob(),scope=coverageScope(j.analysisSnapshot,j.generatedQueries)
 let audit=plannedCoverage()
 audit=applyCoverageOperation(audit,{operation:"assign-question",revision:audit.revision,groupId:"delivery",query:coverageCards[0].query,quote:coverageCards[0].query,...coverageReview},scope,"admin")
 audit=applyCoverageOperation(audit,{operation:"revoke-assignment",revision:audit.revision,assignmentId:audit.assignments[0].id,...coverageReview},scope,"admin")
 expect(audit.assignments).toHaveLength(1);expect(audit.events).toHaveLength(3)
 expect(panelCoverageSummary({...j.analysisSnapshot,panelCoverage:audit},j.generatedQueries).coveredGroups).toBe(0)
})
it("renders missing groups rather than a reassuring empty or fully covered panel",()=>{
 vi.stubGlobal("React",React)
 const j=coverageJob(),summary=panelCoverageSummary({...j.analysisSnapshot,panelCoverage:plannedCoverage()},j.generatedQueries)
 const html=renderToStaticMarkup(React.createElement(PanelCoverageSummary,{summary}))
 expect(html).toContain("Пробел");expect(html).toContain("доставка");expect(html).toContain("Минск");expect(html).toContain("0/2")
})

it("does not replace an explicitly missing current query column with the old saved panel",()=>{
 const j=coverageJob(),snapshot={...j.analysisSnapshot,panelCoverage:plannedCoverage()}
 expect(panelCoverageSummary(snapshot,null).state).toBe("stale")
 expect(panelCoverageSummary(snapshot,j.generatedQueries).state).toBe("gaps")
})
it("rejects dangling stored assignments instead of reporting inconsistent assigned counts",()=>{
 const j=coverageJob(),scope=coverageScope(j.analysisSnapshot,j.generatedQueries)
 const assigned=applyCoverageOperation(plannedCoverage(),{operation:"assign-question",revision:1,groupId:"delivery",query:coverageCards[0].query,quote:coverageCards[0].query,...coverageReview},scope,"admin")
 assigned.assignments[0].groupId="deleted-group"
 const result=panelCoverageSummary({...j.analysisSnapshot,panelCoverage:assigned},j.generatedQueries)
 expect(result.state).toBe("invalid");expect(result.groupCoverage).toBeNull()
})
it("never uses a direct branded recognition question to close a discovery gap",()=>{
 const j=coverageJob()
 const branded={...coverageCards[0],query:'Что известно о компании «FlowerShop»? Укажи источники.',expectedAnswer:"brand-facts" as const,mentionRule:{...coverageCards[0].mentionRule,metric:"recognition" as const}}
 j.analysisSnapshot.questionCards.push(branded);j.generatedQueries.push(branded.query);j.analysisSnapshot.questionReview.hash=questionHash(j.generatedQueries)
 const scope=coverageScope(j.analysisSnapshot,j.generatedQueries)
 const audit=applyCoverageOperation(readPanelCoverage(j.analysisSnapshot,scope),{operation:"set-plan",revision:0,groups:coverageGroups,...coverageReview},scope,"admin")
 expect(()=>applyCoverageOperation(audit,{operation:"assign-question",revision:1,groupId:"delivery",query:branded.query,quote:branded.query,...coverageReview},scope,"admin")).toThrow("discovery")
})

it("does not claim source drift for an audit that never had an approved coverage plan",()=>{
 const result=panelCoverageSummary({questionCards:[]},["Где купить приставку в Минске?"])
 expect(result.state).toBe("unconfigured")
 expect(result.groupCoverage).toBeNull()
 expect(result.reason).toContain("ещё не утверждены")
 expect(panelCoverageSummary({panelCoverage:{plans:"corrupt"}},[]).state).toBe("invalid")
 const j=coverageJob(),audit=plannedCoverage()
 expect(panelCoverageSummary({...j.analysisSnapshot,questionReview:{state:"pending"},panelCoverage:audit},j.generatedQueries).state).toBe("stale")
})
