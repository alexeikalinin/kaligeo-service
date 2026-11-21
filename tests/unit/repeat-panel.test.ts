import { expect, it } from "vitest"
import { createRepeatPlan, repeatSummary } from "@/lib/analysis/repeat-panel"
import type { QuestionCard } from "@/lib/questions/question-cards"
const cards=[{query:"q1",decision:"accept",entityId:"shop",audienceId:"buyers",intent:"buy",mentionRule:{metric:"seller",names:["Shop"]}},{query:"q2",decision:"accept",entityId:"shop",audienceId:"buyers",intent:"buy",mentionRule:{metric:"seller",names:["Shop"]}}] as QuestionCard[]
const plan=createRepeatPlan(cards,["CHATGPT"],"passport","2026-11-19T00:00:00Z",3,24)
function row(query:string,trial:number,response:string){return{query,trial,response,platform:"CHATGPT",status:"COMPLETED",observedAt:new Date(Date.parse(plan.anchorAt)+trial*86400000),sourceEvidence:{responseMetadata:{truncated:false,resolvedModel:"fixture-model"}}}}
it("freezes names, scope, configuration and interval in the panel hash",()=>{
 expect(createRepeatPlan(cards,["CHATGPT"],"passport",plan.anchorAt).hash).toBe(plan.hash)
 expect(createRepeatPlan(cards,["CHATGPT"],"other",plan.anchorAt).hash).not.toBe(plan.hash)
 expect(()=>createRepeatPlan(cards,["CHATGPT"],"p",plan.anchorAt,10)).toThrow()
 expect(()=>createRepeatPlan(cards,["CHATGPT"],"p",plan.anchorAt,3,0)).toThrow()
})
it("does not discard independent trials and reports descriptive wave variation",()=>{
 const rows=[row("q1",0,"Shop"),row("q2",0,"Other"),row("q1",1,"Shop"),row("q2",1,"Shop"),row("q1",2,"Other"),row("q2",2,"Other")]
 const s=repeatSummary(plan,rows)
 expect(s.complete).toBe(true)
 expect(s.platforms[0]).toMatchObject({valid:6,planned:6,meanRate:50,minRate:0,maxRate:100})
})
it("does not turn missing, duplicate or unknown-completeness probes into zero",()=>{
 const rows=[row("q1",0,"Shop"),row("q2",0,"Shop")]
 expect(repeatSummary(plan,rows).platforms[0].meanRate).toBeNull()
 expect(repeatSummary(plan,[...rows,rows[0]]).platforms[0].waves[0].rate).toBeNull()
 expect(repeatSummary(plan,[{...rows[0],sourceEvidence:{}},rows[1]]).platforms[0].waves[0].rate).toBeNull()
})
it("does not accept a future wave collected before its time window",()=>{
 const early={...row("q1",1,"Shop"),observedAt:new Date(plan.anchorAt)}
 expect(repeatSummary(plan,[early,row("q2",1,"Shop")]).platforms[0].waves[1].rate).toBeNull()
})
it("allows baseline answers collected before baseline report completion",()=>{
 const rows=[row("q1",0,"Shop"),row("q2",0,"Shop")].map(r=>({...r,observedAt:new Date(Date.parse(plan.anchorAt)-3600000)}))
 expect(repeatSummary(plan,rows).platforms[0].waves[0].rate).toBe(100)
})
it("retains individual observations but suppresses aggregate variation across changed or unknown models",()=>{
 const rows=Array.from({length:3},(_,trial)=>[row("q1",trial,"Shop"),row("q2",trial,"Other")]).flat()
 const changed=rows.map(r=>r.trial===1?{...r,sourceEvidence:{responseMetadata:{truncated:false,resolvedModel:"new-model"}}}:r)
 const s=repeatSummary(plan,changed)
 expect(s.complete).toBe(false)
 expect(s.platforms[0]).toMatchObject({identityBlocked:true,meanRate:null,minRate:null,maxRate:null,valid:6})
 expect(s.platforms[0].waves[1].rate).toBe(50)
 const unknown=rows.map(r=>({...r,sourceEvidence:{responseMetadata:{truncated:false}}}))
 expect(repeatSummary(plan,unknown).platforms[0].meanRate).toBeNull()
})
