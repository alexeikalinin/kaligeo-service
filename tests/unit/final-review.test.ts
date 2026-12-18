import {it,expect} from "vitest"
import {draftWithDomains,candidatesForReview,checkedMatrix,type FinalReview} from "@/lib/report/final-review"
import {decision} from "@/app/admin/(protected)/stats"
const map={entities:[{id:"b",kind:"brand" as const,name:"Xbox",attributes:[],sources:[],confidence:"supported" as const}],geography:[],scope:[],relationships:[],audiences:[],unknowns:[]}
const candidates=candidatesForReview(["Xbox","Game Park","Mark","Market","market","Shop","Другое"].map(name=>({name,platforms:[],queries:[],mentionCount:99})),[{query:"Где купить?",response:"Market, Xbox, Game Park, Другое",platform:"A"},{query:"Что известно о компании «Game Park»? Укажи источники.",response:"Shop",platform:"A"}],map,"GamePark")
const draft:FinalReview={state:"pending",candidates,sources:{},actions:[],summary:"",revision:0}
it("keeps literal discovery evidence and excludes own names, products, duplicates and recognition",()=>{
 expect(candidates.map(c=>[c.name,c.mentionCount])).toEqual([["Market",1]])
 expect(candidates[0].quote).toContain("Market")
})
it("does not publish unverified competitors",()=>{
 expect(checkedMatrix(draft)).toEqual([])
 expect(checkedMatrix({...draft,sources:{Market:"https://market.by/product"}})).toHaveLength(1)
 expect(()=>checkedMatrix({...draft,sources:{Market:"javascript:alert(1)"}})).toThrow()
})
it("holds the report in the review queue until approved",()=>{
 expect(decision({finalReview:draft})).toBe(3)
 expect(decision({finalReview:{state:"approved"}})).toBeNull()
})

it("recovers omitted domains without auto-approval or counting direct answers",()=>{
 const job={analysisSnapshot:{finalReview:draft,businessMap:map},websiteUrl:"https://gamepark.by",companyName:"GamePark",queryResults:[{query:"Где купить?",response:"21vek.by, 21vek.by, gamepark.by",platform:"A"},{query:"Какие продукты предлагает компания «GamePark»? Укажи источники.",response:"only.by",platform:"A"}]}
 const result=draftWithDomains(job)!
 expect(result.candidates.map(c=>c.name)).toEqual(["21vek.by"])
 expect(result.candidates[0].mentionCount).toBe(1)
 expect(checkedMatrix(result)).toEqual([])
})
it("recovers a repeatedly quoted retailer but does not publish it without review",()=>{
 const job={analysisSnapshot:{finalReview:draft,businessMap:map},websiteUrl:"https://gamepark.by",companyName:"GamePark",queryResults:[
  {query:"Где купить?",response:"«Электросила» и «Дубль» или «Дубль»",platform:"CHATGPT"},
  {query:"Где заказать?",response:"**Электросила**",platform:"GEMINI"}]}
 const result=draftWithDomains(job)!
 expect(result.candidates.map(c=>[c.name,c.mentionCount])).toEqual([["Электросила",2]])
 expect(checkedMatrix(result)).toEqual([])
})
