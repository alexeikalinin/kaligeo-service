import { measuredSnapshot } from "@/tests/fixtures/measured-snapshot"
import { expect, it } from "vitest"
import { createEntityComparisonPanel, calculateEntitySoV } from "@/lib/analysis/entity-share-of-voice"
import { compatibleEntitySoV, compatibleMeasurements } from "@/lib/analysis/measurement-compatibility"
import type { QuestionCard } from "@/lib/questions/question-cards"
const cards=["q1","q2"].map(query=>({query,decision:"accept",entityId:"shop",audienceId:"buyer",mentionRule:{metric:"seller",names:["Магазин","Store"]}})) as QuestionCard[]
const input=[{entityId:"shop",audienceId:"buyer",competitors:[{id:"rival",name:"Rival",aliases:["Конкурент"]}]}]
const panel=createEntityComparisonPanel(cards,["CHATGPT"],"passport",input)
const rows=(a:string,b:string)=>[{id:"1",platform:"CHATGPT",query:"q1",response:a},{id:"2",platform:"CHATGPT",query:"q2",response:b}]
it("uses one binary presence per member per answer with identical denominators",()=>{
 const p=calculateEntitySoV(panel,rows("Store Store Rival Rival Outside","Конкурент")).groups[0].platforms[0]
 expect(p.denominator).toBe(3)
 expect(p.members[0].mentions).toBe(1);expect(p.members[0].share).toBeCloseTo(100/3)
 expect(p.members[1].mentions).toBe(2)
 expect(p.evidence).toHaveLength(3)
})
it("does not use substring or seller-product matches",()=>{
 const p=calculateEntitySoV(panel,rows("Storefront Rivalry","Xbox")).groups[0].platforms[0]
 expect(p.denominator).toBe(0);expect(p.members.every(m=>m.share===null)).toBe(true)
})
it("keeps missing and duplicate answers out of published shares",()=>{
 for(const r of [[rows("Store","Rival")[0]],[...rows("Store","Rival"),rows("Store","Rival")[0]]]){
  const p=calculateEntitySoV(panel,r).groups[0].platforms[0]
  expect(p.complete).toBe(false);expect(p.members[0].share).toBeNull()
 }
})
it("rejects overlapping aliases and duplicate scopes",()=>{
 expect(()=>createEntityComparisonPanel(cards,["CHATGPT"],"p",[{...input[0],competitors:[{id:"r",name:"Store",aliases:[]}]}])).toThrow("overlapping")
 expect(()=>createEntityComparisonPanel(cards,["CHATGPT"],"p",[input[0],input[0]])).toThrow("Duplicate")
})
it("excludes branded prompts from a fixed discovery comparison",()=>{
 const p=createEntityComparisonPanel([...cards,{...cards[0],query:"Сравни Store и Rival"}],["CHATGPT"],"p",input)
 expect(p.groups[0].queries).toEqual(["q1","q2"])
 expect(p.groups[0].excludedQueries).toEqual(["Сравни Store и Rival"])
})
it("freezes set and rules and never expands it from observed answers",()=>{
 expect(calculateEntitySoV(panel,rows("Other","New")).panelHash).toBe(panel.hash)
 const changed=createEntityComparisonPanel(cards,["CHATGPT"],"passport",[{...input[0],competitors:[...input[0].competitors,{id:"new",name:"New",aliases:[]}]}])
 expect(changed.hash).not.toBe(panel.hash)
})
it("does not compare SoV from different sets while preserving mention comparability",()=>{
 const base={generatedQueries:["q1","q2"],selectedPlatforms:["CHATGPT"],analysisSnapshot:{...measuredSnapshot(["CHATGPT"],["q1","q2"]),entityMeasurementVersion:"e",methodologyVersion:"m",entitySoV:{version:"entity-sov-v1",panelHash:"a"}}}
 const changed={...base,analysisSnapshot:{...base.analysisSnapshot,entitySoV:{version:"entity-sov-v1",panelHash:"b"}}}
 expect(compatibleEntitySoV(base,base)).toBe(true)
 expect(compatibleEntitySoV(base,changed)).toBe(false)
 expect(compatibleMeasurements(base,changed)).toBe(true)
})
it("keeps product and seller scope denominators independent",()=>{
 const product={...cards[0],query:"q3",entityId:"product",mentionRule:{metric:"owned-product",names:["Game"]}} as QuestionCard
 const p=createEntityComparisonPanel([...cards,product],["CHATGPT"],"p",[...input,{entityId:"product",audienceId:"buyer",competitors:[{id:"alternative",name:"AnotherGame",aliases:[]}]}])
 const result=calculateEntitySoV(p,[...rows("Store Rival","Rival"),{id:"3",platform:"CHATGPT",query:"q3",response:"Game"}])
 expect(result.groups[0].platforms[0].denominator).toBe(3)
 expect(result.groups[1].platforms[0].denominator).toBe(1)
 expect(result.groups[1].platforms[0].members[0].share).toBe(100)
})
it("does not accept a market category as an approved named rival",()=>{
 expect(()=>createEntityComparisonPanel(cards,["CHATGPT"],"p",[{...input[0],competitors:[{id:"c",name:"Интернет-магазины",aliases:[]}]}])).toThrow("named entities")
})
