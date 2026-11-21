import { applyFactOperation, captureFactSource, readFactualAudit, type FactAnswer, type FactualAudit } from "@/lib/facts/journal"
import { mapHash, type BusinessMap } from "@/lib/questions/business-map"
export const factMap:BusinessMap={entities:[{id:"brand",name:"Brand",kind:"company",attributes:[],sources:[],confidence:"supported"}],relationships:[],audiences:[{id:"buyers",name:"Buyers",needs:[],entityIds:["brand"],sources:[],confidence:"supported"}],geography:[],scope:[{entityId:"brand",audienceId:"buyers",metric:"company",rationale:"business"}],unknowns:[]}
export const reviewInput={reviewerName:"QA operator",rationale:"Compared the exact claim with the approved dated source excerpt",humanAttestation:true as const}
export const factAnswer:FactAnswer={kind:"query-result",id:"answer",response:"Адрес: Минск.",query:"Где офис?",platform:"CHATGPT",recordedAt:new Date("2026-11-21T10:00:00Z"),timeBasis:"projection-recorded-time",runKey:"audit",trial:0,links:[{url:"https://brand.test/about",origin:"text_url"}]}
export const factContext={actor:"admin-session",map:factMap,now:new Date("2026-11-21T12:00:00Z"),answer:factAnswer}
export function approvedRegistry():FactualAudit{
 let audit=readFactualAudit(null,mapHash(factMap))
 const source=captureFactSource({url:"https://brand.test/about",status:200,headers:{"content-type":"text/html"},body:"<p>Адрес: Минск.</p><p>Новый адрес: Гродно.</p>",redirects:[]},"https://brand.test/about",factContext.now)
 audit=applyFactOperation(audit,{operation:"capture-source",revision:audit.revision,url:source.url},{...factContext,source})
 audit=applyFactOperation(audit,{operation:"draft-fact",revision:audit.revision,factId:"address",entityId:"brand",predicate:"office-address",value:"Минск",sourceId:source.id,sourceQuote:"Адрес: Минск.",validFrom:"2026-01-01T00:00:00Z",validUntil:null},factContext)
 return applyFactOperation(audit,{operation:"approve-fact",revision:audit.revision,factId:"address",factVersion:1,...reviewInput},factContext)
}
export function registeredClaim(){const audit=approvedRegistry();return applyFactOperation(audit,{operation:"register-claim",revision:audit.revision,factId:"address",factVersion:1,answerKind:"query-result",answerId:factAnswer.id,start:0,end:factAnswer.response.length,quote:factAnswer.response},factContext)}
