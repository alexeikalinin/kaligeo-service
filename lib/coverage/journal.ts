import { createHash, randomUUID } from "node:crypto"
import { z } from "zod"
import { assertCardsApproved, type QuestionCard } from "../questions/question-cards"
import { isQuestionSetApproved, type QuestionReview } from "../questions/review"
import { mapHash, validateBusinessMap, type BusinessMap } from "../questions/business-map"
const id=z.string().trim().min(1).max(100)
const review={reviewerName:z.string().trim().min(2).max(120),rationale:z.string().trim().min(20).max(2000),humanAttestation:z.literal(true)}
export const coverageGroupSchema=z.object({id,entityId:id,audienceId:id,metric:z.enum(["company","owned-product","seller"]),need:z.string().trim().min(1).max(500),intent:z.enum(["recommendation","comparison","information"]),geographyName:z.string().trim().min(1).max(300).nullable(),minQuestions:z.number().int().min(1).max(10)})
const planSchema=z.object({hash:z.string(),groups:z.array(coverageGroupSchema).min(1).max(100),approvedAt:z.string().datetime(),actor:z.string(),...review})
const assignmentSchema=z.object({id,planHash:z.string(),groupId:id,query:z.string().min(1).max(1000),quote:z.string().min(1).max(1000),at:z.string().datetime(),actor:z.string(),...review})
const eventSchema=z.object({id,operation:z.enum(["set-plan","assign-question","revoke-assignment"]),reference:z.string(),at:z.string().datetime(),actor:z.string(),...review})
export const panelCoverageSchema=z.object({version:z.literal("panel-coverage-v1"),revision:z.number().int().nonnegative(),businessMapHash:z.string(),cardsHash:z.string(),sourceQueries:z.array(z.string()),plans:z.array(planSchema).max(20),assignments:z.array(assignmentSchema).max(2000),revocations:z.array(z.object({assignmentId:id,eventId:id})).max(2000),events:z.array(eventSchema).max(2500)})
export type PanelCoverage=z.infer<typeof panelCoverageSchema>
export type CoverageGroup=z.infer<typeof coverageGroupSchema>
export const coverageOperationSchema=z.discriminatedUnion("operation",[
 z.object({operation:z.literal("set-plan"),revision:z.number().int().nonnegative(),groups:z.array(coverageGroupSchema).min(1).max(100),...review}),
 z.object({operation:z.literal("assign-question"),revision:z.number().int().nonnegative(),groupId:id,query:z.string().min(1).max(1000),quote:z.string().min(1).max(1000),...review}),
 z.object({operation:z.literal("revoke-assignment"),revision:z.number().int().nonnegative(),assignmentId:id,...review}),
])
export type CoverageOperation=z.infer<typeof coverageOperationSchema>
function stable(value:unknown):string{
 if(value===null||typeof value!=="object")return JSON.stringify(value)
 if(Array.isArray(value))return `[${value.map(stable).join(",")}]`
 return `{${Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${JSON.stringify(k)}:${stable(v)}`).join(",")}}`
}
const digest=(value:unknown)=>createHash("sha256").update(stable(value)).digest("hex")
/** Full card annotations/rules are bound; changing only a need/intent invalidates old coverage too. */
export function coverageCardsHash(queries:string[],cards:QuestionCard[]){return digest({queries,cards:[...cards].sort((a,b)=>a.query<b.query?-1:a.query>b.query?1:0)})}
export function coveragePlanHash(scope:Pick<CoverageScope,"businessMapHash"|"cardsHash">,groups:CoverageGroup[]){return digest({businessMapHash:scope.businessMapHash,cardsHash:scope.cardsHash,groups})}
export interface CoverageScope{map:BusinessMap;cards:QuestionCard[];queries:string[];businessMapHash:string;cardsHash:string}
export function coverageScope(snapshot:unknown,generatedQueries?:unknown):CoverageScope{
 const s=snapshot as {businessMap?:unknown;businessMapReview?:{state?:string;hash?:string};questionCards?:QuestionCard[];questionReview?:QuestionReview;panelCoverage?:{sourceQueries?:unknown}}|null
 const map=validateBusinessMap(s?.businessMap),hash=mapHash(map)
 const queries=generatedQueries!==undefined?generatedQueries:s?.panelCoverage?.sourceQueries??s?.questionCards?.map(c=>c.query)
 if(s?.businessMapReview?.state!=="approved"||s.businessMapReview.hash!==hash||!Array.isArray(queries)||queries.some(q=>typeof q!=="string"||!q.trim())||!Array.isArray(s.questionCards)||!isQuestionSetApproved(queries,s.questionReview))throw Error("Coverage requires current business map and question approval")
 assertCardsApproved(s.questionCards,queries,map)
 return{map,cards:s.questionCards,queries,businessMapHash:hash,cardsHash:coverageCardsHash(queries,s.questionCards)}
}
export function readPanelCoverage(snapshot:unknown,scope?:CoverageScope):PanelCoverage{
 const raw=(snapshot as {panelCoverage?:unknown}|null)?.panelCoverage
 return raw===undefined?{version:"panel-coverage-v1",revision:0,businessMapHash:scope?.businessMapHash??"",cardsHash:scope?.cardsHash??"",sourceQueries:scope?.queries??[],plans:[],assignments:[],revocations:[],events:[]}:panelCoverageSchema.parse(raw)
}
export function validateCoverageGroups(groups:CoverageGroup[],map:BusinessMap){
 if(new Set(groups.map(g=>g.id)).size!==groups.length)throw Error("Duplicate coverage group ID")
 const tuples=groups.map(g=>[g.entityId,g.audienceId,g.metric,g.need,g.intent,g.geographyName].join("\u0000"))
 if(new Set(tuples).size!==tuples.length)throw Error("Duplicate coverage requirement")
 for(const g of groups){
  const audience=map.audiences.find(a=>a.id===g.audienceId)
  if(!map.scope.some(s=>s.entityId===g.entityId&&s.audienceId===g.audienceId&&s.metric===g.metric)||audience?.confidence!=="supported"||!audience.needs.includes(g.need))throw Error("Group must use an approved scope, audience and need from the business map")
  if(g.geographyName!==null&&!map.geography.some(geo=>geo.name===g.geographyName&&geo.confidence==="supported"))throw Error("Expected geography must be supported by the approved map")
 }
 // Check actual map requirements, without multiplying all needs × intents × geographies.
 for(const s of map.scope){
  const groupsForScope=groups.filter(g=>g.entityId===s.entityId&&g.audienceId===s.audienceId&&g.metric===s.metric)
  if(!groupsForScope.length)throw Error("Expected groups must include every approved scope")
  const audience=map.audiences.find(a=>a.id===s.audienceId)!
  if(!audience.needs.length||audience.needs.some(need=>!groupsForScope.some(g=>g.need===need)))throw Error("Expected groups must include every approved audience need; clarify empty needs first")
 }
 for(const geo of map.geography.filter(g=>g.confidence==="supported"))if(!groups.some(g=>g.geographyName===geo.name))throw Error("Expected groups must include every supported geography at least once")
}
export function applyCoverageOperation(audit:PanelCoverage,input:CoverageOperation,scope:CoverageScope,actor:string,now=new Date()):PanelCoverage{
 if(audit.revision!==input.revision)throw Error("Coverage revision conflict")
 if(audit.businessMapHash!==scope.businessMapHash||audit.cardsHash!==scope.cardsHash)throw Error("Coverage source scope changed; retain history and start a new audit")
 const next=structuredClone(audit),at=now.toISOString(),eventId=randomUUID()
 const evidence={actor,at,reviewerName:input.reviewerName,rationale:input.rationale,humanAttestation:true as const}
 let reference:string
 if(input.operation==="set-plan"){
  validateCoverageGroups(input.groups,scope.map)
  const hash=coveragePlanHash(scope,input.groups)
  if(next.plans.some(p=>p.hash===hash))throw Error("This coverage plan was already approved")
  next.plans.push({hash,groups:input.groups,approvedAt:at,...evidence});reference=hash
 }else{
  const plan=next.plans.at(-1)
  if(!plan)throw Error("Approve expected coverage groups first")
  const active=next.assignments.filter(a=>a.planHash===plan.hash&&!next.revocations.some(r=>r.assignmentId===a.id))
  if(input.operation==="assign-question"){
   const group=plan.groups.find(g=>g.id===input.groupId),card=scope.cards.find(c=>c.query===input.query)
   if(!group||!card||card.decision!=="accept"||card.mentionRule.metric==="recognition")throw Error("Use an approved discovery question and current group")
   if(card.entityId!==group.entityId||card.audienceId!==group.audienceId||card.mentionRule.metric!==group.metric)throw Error("Question and expected group have different target scope")
   if(card.measurementIntent&&card.measurementIntent!==group.intent)throw Error("Question intent contradicts the expected group")
   if(!card.query.includes(input.quote))throw Error("Coverage evidence quote must occur in the exact question")
   if(active.some(a=>a.query===input.query))throw Error("Question already assigned; revoke its prior assignment first")
   reference=randomUUID();next.assignments.push({id:reference,planHash:plan.hash,groupId:group.id,query:card.query,quote:input.quote,...evidence})
  }else{
   if(!active.some(a=>a.id===input.assignmentId))throw Error("Active coverage assignment not found")
   reference=input.assignmentId;next.revocations.push({assignmentId:reference,eventId})
  }
 }
 next.events.push({id:eventId,operation:input.operation,reference,...evidence});next.revision++
 return panelCoverageSchema.parse(next)
}
