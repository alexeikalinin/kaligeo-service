import { measurementVersion } from "./entity-visibility"
import { coverageScope } from "../coverage/journal"
import { panelCoverageSummary } from "./panel-coverage"
import { createHash } from "node:crypto"
import type { QuestionCard } from "../questions/question-cards"
/** Stratify the bounded panel by approved entity, audience, need and measurement intent. No market-demand claim. */
export function monitoringPanel(cards:QuestionCard[],limit=5){
 if(!Number.isInteger(limit)||limit<1||limit>20)return null
 const eligible=cards.filter(c=>c.decision==="accept"&&c.mentionRule.metric!=="recognition").sort((a,b)=>a.query<b.query?-1:a.query>b.query?1:0)
 if(eligible.some(c=>!c.query.trim()||!c.entityId?.trim()||!c.audienceId?.trim()||!c.need?.trim()||!c.intent?.trim()||!c.mentionRule.names.length||c.mentionRule.names.some(n=>!n.trim())))return null
 if(new Set(eligible.map(c=>c.query)).size!==eligible.length)return null
 const groups=new Map<string,QuestionCard[]>()
 for(const c of eligible){const key=JSON.stringify([c.entityId,c.audienceId,c.need,c.measurementIntent??c.intent,c.mentionRule.metric]);groups.set(key,[...(groups.get(key)??[]),c])}
 if(!groups.size||groups.size>limit)return null
 const selected:QuestionCard[]=[]
 for(let i=0;selected.length<Math.min(limit,eligible.length);i++)for(const group of groups.values()){if(group[i]&&selected.length<limit)selected.push(group[i])}
 return {cards:selected,groups:groups.size,hash:createHash("sha256").update(JSON.stringify(selected.map(c=>({query:c.query,names:c.mentionRule.names,entityId:c.entityId,audienceId:c.audienceId,need:c.need,intent:c.intent,measurementIntent:c.measurementIntent??null,metric:c.mentionRule.metric})))).digest("hex")}
}

/** Only an operator-approved, current coverage plan may authorize a paid short wave. */
export function approvedMonitoringPanel(snapshot:unknown,generatedQueries:unknown,limit=5){
 if(!Number.isInteger(limit)||limit<1||limit>20)return null
 try{
  const scope=coverageScope(snapshot,generatedQueries)
  const coverage=panelCoverageSummary(snapshot,generatedQueries)
  if(coverage.state!=="covered"||!coverage.planHash||!coverage.groups.length)return null
  const groups=[...coverage.groups].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
  if(groups.reduce((sum,group)=>sum+group.minQuestions,0)>limit)return null
  const selected:{groupId:string;query:string;quote:string;reviewedAt:string}[]=[]
  const candidates=groups.map(group=>({group,questions:[...group.questions].sort((a,b)=>a.query<b.query?-1:a.query>b.query?1:0)}))
  for(const {group,questions} of candidates){
   if(questions.length<group.minQuestions)return null
   for(const question of questions.slice(0,group.minQuestions))selected.push({groupId:group.id,...question})
  }
  for(let index=0;selected.length<limit;index++){
   let added=false
   for(const {group,questions} of candidates){const question=questions[group.minQuestions+index];if(question&&selected.length<limit){selected.push({groupId:group.id,...question});added=true}}
   if(!added)break
  }
  const cards=selected.map(item=>scope.cards.find(card=>card.query===item.query)!)
  if(new Set(cards.map(card=>card.query)).size!==cards.length||cards.some(card=>!card||card.mentionRule.metric==="recognition"))return null
  const hash=createHash("sha256").update(JSON.stringify({version:"approved-monitoring-panel-v1",planHash:coverage.planHash,businessMapHash:scope.businessMapHash,cardsHash:scope.cardsHash,groups:groups.map(group=>({id:group.id,need:group.need,intent:group.intent,geographyName:group.geographyName,minQuestions:group.minQuestions})),selected})).digest("hex")
  return{cards,groups:groups.length,hash,coveragePlanHash:coverage.planHash,entityMeasurementVersion:measurementVersion(scope.map,scope.cards)}
 }catch{return null}
}
