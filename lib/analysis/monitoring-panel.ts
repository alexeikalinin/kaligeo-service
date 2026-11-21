import { createHash } from "node:crypto"
import type { QuestionCard } from "../questions/question-cards"
/** Stratify the bounded panel by approved entity, audience and intent. No market-demand claim. */
export function monitoringPanel(cards:QuestionCard[],limit=5){
 const eligible=cards.filter(c=>c.decision==="accept"&&c.mentionRule.metric!=="recognition").sort((a,b)=>a.query<b.query?-1:a.query>b.query?1:0)
 if(new Set(eligible.map(c=>c.query)).size!==eligible.length)return null
 const groups=new Map<string,QuestionCard[]>()
 for(const c of eligible){const key=JSON.stringify([c.entityId,c.audienceId,c.intent,c.mentionRule.metric]);groups.set(key,[...(groups.get(key)??[]),c])}
 if(!groups.size||groups.size>limit)return null
 const selected:QuestionCard[]=[]
 for(let i=0;selected.length<Math.min(limit,eligible.length);i++)for(const group of groups.values()){if(group[i]&&selected.length<limit)selected.push(group[i])}
 return {cards:selected,groups:groups.size,hash:createHash("sha256").update(JSON.stringify(selected.map(c=>({query:c.query,names:c.mentionRule.names,entityId:c.entityId,audienceId:c.audienceId,intent:c.intent})))).digest("hex")}
}
