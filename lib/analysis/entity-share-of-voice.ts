import { isCompetitorCategory } from "./competitor-names"
import { createHash } from "node:crypto"
import { z } from "zod"
import { literalMention } from "./entity-visibility"
import type { QuestionCard } from "../questions/question-cards"
export const comparisonGroupSchema=z.object({entityId:z.string().min(1),audienceId:z.string().min(1),competitors:z.array(z.object({id:z.string().min(1),name:z.string().trim().min(1),aliases:z.array(z.string().trim().min(1)).max(20)})).min(1).max(10)})
export type ComparisonGroupInput=z.infer<typeof comparisonGroupSchema>
export interface EntityComparisonPanel {
 version:"entity-comparison-panel-v1";hash:string;passportHash:string;platforms:string[];
 groups:{entityId:string;audienceId:string;queries:string[];excludedQueries:string[];members:{id:string;name:string;names:string[];target:boolean}[]}[]
}
const normalize=(v:string)=>v.normalize("NFKC").toLowerCase().trim()
/** Explicit user-selected competitors only; discovery cannot silently change this set. */
export function createEntityComparisonPanel(cards:QuestionCard[],platforms:string[],passportHash:string,input:ComparisonGroupInput[]):EntityComparisonPanel {
 const parsed=z.array(comparisonGroupSchema).min(1).max(30).parse(input)
 if(!passportHash||!platforms.length)throw new Error("Comparison requires a measurement passport and platforms")
 if(new Set(parsed.map(g=>JSON.stringify([g.entityId,g.audienceId]))).size!==parsed.length)throw new Error("Duplicate comparison scope")
 const groups=parsed.map(g=>{
  if(g.competitors.some(c=>isCompetitorCategory(c.name)))throw new Error("Competitors must be named entities, not categories")
  const eligible=cards.filter(c=>c.decision==="accept"&&c.entityId===g.entityId&&c.audienceId===g.audienceId&&c.mentionRule.metric!=="recognition")
  if(!eligible.length)throw new Error("Comparison scope has no approved discovery questions")
  const targetNames=[...new Set(eligible.flatMap(c=>c.mentionRule.names))]
  const members=[{id:"target",name:targetNames[0],names:targetNames,target:true},...g.competitors.map(c=>({id:c.id,name:c.name,names:[...new Set([c.name,...c.aliases])],target:false}))]
  if(new Set(members.map(m=>m.id)).size!==members.length)throw new Error("Duplicate member ID")
  for(let i=0;i<members.length;i++)for(let j=i+1;j<members.length;j++){
   if(members[i].names.some(a=>members[j].names.some(b=>literalMention(normalize(a),normalize(b))>=0||literalMention(normalize(b),normalize(a))>=0)))throw new Error("Ambiguous overlapping comparison names")
  }
  const allNames=members.flatMap(m=>m.names)
  const queries=eligible.filter(c=>!allNames.some(n=>literalMention(c.query,n)>=0)).map(c=>c.query)
  if(!queries.length||new Set(queries).size!==queries.length)throw new Error("Comparison requires unique unbranded questions")
  return {entityId:g.entityId,audienceId:g.audienceId,queries,excludedQueries:eligible.filter(c=>!queries.includes(c.query)).map(c=>c.query),members}
 })
 const contract={version:"entity-comparison-panel-v1" as const,passportHash,platforms:[...new Set(platforms)].sort(),groups}
 return {...contract,hash:createHash("sha256").update(JSON.stringify(contract)).digest("hex")}
}
export function calculateEntitySoV(panel:EntityComparisonPanel,rows:{id:string;query:string;platform:string;response:string}[]){
 const groups=panel.groups.map(g=>({entityId:g.entityId,audienceId:g.audienceId,excludedQueries:g.excludedQueries,
  platforms:panel.platforms.map(platform=>{
   const counts=new Map(g.members.map(m=>[m.id,0])),evidence:{answerId:string;query:string;memberId:string;quote:string}[]=[]
   let answered=0
   for(const query of g.queries){
    const matches=rows.filter(r=>r.platform===platform&&r.query===query)
    if(matches.length!==1||!matches[0].response.trim())continue
    answered++
    for(const member of g.members){
     const row=matches[0],hit=member.names.map(name=>({name,index:literalMention(row.response,name)})).find(h=>h.index>=0)
     if(!hit)continue
     counts.set(member.id,counts.get(member.id)!+1)
     evidence.push({answerId:row.id,query,memberId:member.id,quote:row.response.slice(Math.max(0,hit.index-80),hit.index+hit.name.length+120)})
    }
   }
   const denominator=[...counts.values()].reduce((a,b)=>a+b,0),complete=answered===g.queries.length
   return {platform,planned:g.queries.length,answered,complete,denominator,
    members:g.members.map(m=>({id:m.id,name:m.name,target:m.target,mentions:counts.get(m.id)!,share:complete&&denominator?100*counts.get(m.id)!/denominator:null})),evidence}
  })}))
 return {version:"entity-sov-v1" as const,panelHash:panel.hash,groups,
  limitation:"Бинарные присутствия брендов в одинаковых ответах. Упоминание не равно рекомендации; доля не является долей рынка. Отдельные сущности и аудитории не смешиваются."}
}
export function entitySoVNotes(snapshot:unknown):string[]{
 const s=snapshot as {entitySoV?:ReturnType<typeof calculateEntitySoV>;comparisonSelection?:string}|null
 if(s?.entitySoV?.version!=="entity-sov-v1")return["Доля упоминаний среди конкурентов: N/A — утверждённая панель сравнения не сохранена."]
 return [s.entitySoV.limitation,`Выбор состава: ${s.comparisonSelection==="prospective"?"до опроса":"после получения ответов; возможен выборочный состав конкурентов"}.`,
  ...s.entitySoV.groups.flatMap(g=>g.platforms.map(p=>`${g.entityId}/${g.audienceId} · ${p.platform}: ${p.answered}/${p.planned} ответов; сумма присутствий ${p.denominator}. ${p.members.map(m=>`${m.name}: ${m.share===null?"N/A":`${Math.round(m.share)}%`} (${m.mentions} присутствий)`).join("; ")}. Исключено брендовых вопросов: ${g.excludedQueries.length}.`))]
}
