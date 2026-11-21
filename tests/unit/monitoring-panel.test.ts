import { expect, it } from "vitest"
import { monitoringPanel } from "@/lib/analysis/monitoring-panel"
import type { QuestionCard } from "@/lib/questions/question-cards"
const card=(query:string,entityId:string)=>({query,entityId,audienceId:"a",intent:"choice",decision:"accept",mentionRule:{metric:"company",names:[entityId]}} as QuestionCard)
it("covers all approved groups before filling the bounded panel",()=>{
 const p=monitoringPanel([card("q1","a"),card("q2","a"),card("q3","a"),card("q4","b"),card("q5","b")],3)!
 expect(p.groups).toBe(2);expect(p.cards.map(c=>c.entityId)).toEqual(["a","b","a"])
 expect(p.hash).toBe(monitoringPanel([...p.cards],3)?.hash)
})
it("refuses to silently omit groups or count duplicate questions",()=>{
 expect(monitoringPanel([card("q1","a"),card("q2","b")],1)).toBeNull()
 expect(monitoringPanel([card("q1","a"),card("q1","a")])).toBeNull()
})
