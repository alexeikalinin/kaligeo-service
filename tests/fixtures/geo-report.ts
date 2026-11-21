import type { BusinessMap } from "@/lib/questions/business-map"
import type { QuestionCard } from "@/lib/questions/question-cards"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
const map:BusinessMap={entities:[{id:"company",name:"Brand",kind:"company",attributes:[],sources:[],confidence:"supported"}],relationships:[],audiences:[{id:"buyers",name:"Покупатели",needs:["choice"],entityIds:["company"],sources:[],confidence:"supported"}],geography:[],scope:[{entityId:"company",audienceId:"buyers",metric:"company",rationale:"Choice"}],unknowns:[]}
const card=(query:string,metric:"company"|"recognition"="company"):QuestionCard=>({query,entityId:"company",audienceId:"buyers",need:"choice",intent:"choice",rationale:"Selected",expectedAnswer:metric==="recognition"?"brand-facts":"companies",mentionRule:{metric,names:["Brand"],explanation:"Approved name"},evidence:[],decision:"accept",critique:"Accepted"})
export function geoReportJob(){
 const cards=[card("Где заказать услугу?"),card("Кого выбрать?"),card("Что известно о компании Brand?","recognition")]
 const queries=cards.map(c=>c.query),platforms=["CHATGPT","GEMINI"]
 const rows=platforms.flatMap((platform,i)=>queries.map((query,n)=>({id:`${platform}-${n}`,platform,query,response:n===2||n===i?"Brand":"Other",brandMentioned:false,positionScore:0,sentiment:"positive",competitors:[],sources:[]})))
 return{id:"geo",companyName:"Brand",websiteUrl:"https://brand.test",niche:"Services",market:"ru",tier:"STANDARD",status:"COMPLETED",reportToken:"secret-token",clientEmail:"qa@example.test",competitors:[],createdAt:new Date("2026-11-19T00:00:00Z"),completedAt:new Date("2026-11-20T00:00:00Z"),selectedPlatforms:platforms,generatedQueries:queries,queryResults:rows,pdfUrl:"https://blob.test/stale.pdf",analysisSnapshot:{scoreVersion:"entity-frequency-v1",entityMeasurementVersion:"e1",methodologyVersion:"m1",businessMap:map,questionCards:cards,measurementPassport:{...createMeasurementPassport(platforms,queries),recordedAt:"2026-11-19T00:00:00Z"}},report:{overallScore:99,visibilityScores:{},competitorMatrix:[],weakPoints:[],actionPlan:{"30d":[],"60d":[],"90d":[]}}}
}
