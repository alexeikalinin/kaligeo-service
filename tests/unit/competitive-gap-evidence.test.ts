import { createHash } from "node:crypto"
import { expect,it } from "vitest"
import {createCompetitiveGapScope,evaluateCompetitiveGap,type CompetitiveGapReview} from "@/lib/analysis/competitive-gap-evidence"
const hash=(text:string)=>createHash("sha256").update(text).digest("hex")
function fixture(){
 const source=(id:string,domain:string,text:string)=>({id,url:`https://${domain}/page`,finalUrl:`https://${domain}/page`,capturedAt:"2026-11-27T10:00:00.000Z",status:200,contentType:"text/html",rawHash:hash("html:"+text),text,textHash:hash(text),method:"public-http-html-text-v1" as const})
 const captures=[source("own","brand.test","Общая информация о продукте."),source("rival","rival.test","Поставка включает интеграцию ERP.")]
 const scope=createCompetitiveGapScope({version:"competitive-gap-scope-v1",topic:"Интеграция ERP",target:{id:"brand",name:"Brand",origin:"https://brand.test/",sourceIds:["own"],actionSourceId:"own"},competitor:{id:"rival",name:"Rival",origin:"https://rival.test/",sourceIds:["rival"]}})
 const ref=(index:number)=>({sourceId:captures[index].id,textHash:captures[index].textHash,rawHash:captures[index].rawHash,capturedAt:captures[index].capturedAt})
 const review:CompetitiveGapReview={version:"competitive-gap-review-v1",scopeHash:scope.hash,reviewedAt:"2026-11-27T11:00:00.000Z",reviewerId:"operator",humanAttestation:true,rationale:"Человек проверил релевантность темы и точный смысл цитаты.",competitorSupport:[{...ref(1),quote:captures[1].text,start:0,end:captures[1].text.length}],targetReview:{result:"not-observed-in-selected-captures",captures:[ref(0)],coverageRationale:"Человек прочитал весь выбранный сохранённый текст страницы клиента."}}
 // Evaluation accepts the frozen scope body; hashes are independently recomputed.
 const {hash:scopeHash,...body}=scope
 return{scope:body,scopeHash,captures,review}
}
it("requires human support and full selected capture review, never infers a gap from URL co-occurrence",()=>{
 const f=fixture()
 expect(evaluateCompetitiveGap(f.scope,f.captures,null).state).toBe("unknown")
 const result=evaluateCompetitiveGap(f.scope,f.captures,f.review)
 expect(result.state).toBe("human-reviewed-limited-gap")
 expect(evaluateCompetitiveGap(createCompetitiveGapScope(f.scope),f.captures,f.review).state).toBe("human-reviewed-limited-gap")
 expect(evaluateCompetitiveGap({...f.scope,hash:"bad"},f.captures,f.review).state).toBe("stale")
 expect(result.evidence).toHaveLength(2)
 expect(result.action).toMatchObject({url:"https://brand.test/page",effect:"hypothesis",expectedGeoMetric:"discovery-mention-rate"})
 expect(result.notes.join(" ")).toContain("не доказывает отсутствие темы на всём сайте")
 expect(result).not.toHaveProperty("reviewerId")
})
it("invalidates stale source hashes, scope, exact spans and cross-participant redirects",()=>{
 for(const mutate of [(f:ReturnType<typeof fixture>)=>{f.captures[0].text+="changed"},(f:ReturnType<typeof fixture>)=>{f.captures[1].rawHash=hash("new")},(f:ReturnType<typeof fixture>)=>{f.review.competitorSupport[0].end--},(f:ReturnType<typeof fixture>)=>{f.captures[1].finalUrl="https://brand.test/rival"},(f:ReturnType<typeof fixture>)=>{f.scope.topic="changed"}]){
  const f=fixture();mutate(f);const result=evaluateCompetitiveGap(f.scope,f.captures,f.review)
  expect(result.state).toBe("stale");expect(result.action).toBeNull();expect(result.evidence).toEqual([])
 }
})
it("keeps unresolved and observed manual topic checks distinct without publishing a remediation hypothesis",()=>{
 const f=fixture();f.review.targetReview.result="unresolved"
 expect(evaluateCompetitiveGap(f.scope,f.captures,f.review)).toMatchObject({state:"unknown",action:null})
 f.review.targetReview.result="observed"
 expect(evaluateCompetitiveGap(f.scope,f.captures,f.review)).toMatchObject({state:"no-gap-observed",action:null})
})
it("rejects incomplete target review, duplicate identities, future captures and absent manual attestation",()=>{
 const f=fixture();f.review.targetReview.captures=[]
 expect(evaluateCompetitiveGap(f.scope,f.captures,f.review).state).toBe("invalid")
 const duplicate=fixture();duplicate.captures.push(duplicate.captures[0])
 expect(evaluateCompetitiveGap(duplicate.scope,duplicate.captures,duplicate.review).state).toBe("invalid")
 const future=fixture();future.review.reviewedAt="2026-11-26T11:00:00.000Z"
 expect(evaluateCompetitiveGap(future.scope,future.captures,future.review).state).toBe("stale")
 const noHuman=fixture()
 expect(evaluateCompetitiveGap(noHuman.scope,noHuman.captures,{...noHuman.review,humanAttestation:false}).state).toBe("invalid")
})
it("requires an explicitly selected target action source, rather than choosing a random URL",()=>{
 const f=fixture()
 expect(()=>createCompetitiveGapScope({...f.scope,target:{...f.scope.target,actionSourceId:"rival"}})).toThrow("explicitly selected")
})
