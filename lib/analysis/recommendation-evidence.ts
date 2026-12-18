import { literalMention } from "./entity-visibility"
export const RECOMMENDATION_VERSION = "recommendation-rules-v2"
export type RecommendationLabel = "absent" | "recommended" | "not_recommended" | "mentioned" | "unknown"
export interface RecommendationEvidence {
  version: typeof RECOMMENDATION_VERSION
  label: RecommendationLabel
  rank: number | null
  quote: string | null
  rankQuote: string | null
  reason: string
}
const positive=/(?:^|[^\p{L}\p{N}_])(?:рекомендую|рекомендуем|советую|советуем|recommend|suggest|выбирайте|choose)\s+(?:(?:компанию|сервис|магазин|the)\s+)?$/iu
function directPositive(clause:string,names:string[]) {
  return names.some(name=>{
    const index=literalMention(clause,name)
    if(index<0)return false
    const prefix=clause.slice(0,index).replace(/\*/g, "")
    return positive.test(prefix)
  })
}
const negative=/(?:^|[^\p{L}\p{N}_])(?:не\s+(?:рекомендую|рекомендуем|советую|советуем|выбирайте)|не\s+стоит\s+выбирать|not\s+recommended|(?:not|never|don't|wouldn't|shouldn't|couldn't|won't)\s+(?:recommend|suggest|choose)|avoid)(?=$|[^\p{L}\p{N}_])/iu
// Cyrillic boundary after a word must not use JS \b (ASCII semantics).
const negativeRu=/(?:не\s+(?:рекомендую|рекомендуем|советую|советуем|выбирайте)|не\s+стоит\s+выбирать)(?=\s|[,:.!?]|$)/iu
function directNegative(clause:string,names:string[]) {
  return names.some(name=>{
    const index=literalMention(clause,name)
    if(index<0)return false
    const before=clause.slice(0,index).replace(/\*/g, "")
    const after=clause.slice(index+name.length).replace(/\*/g, "")
    return /(?:^|[^\p{L}\p{N}_])(?:не\s+(?:рекомендую|рекомендуем|советую|советуем|выбирайте)|не\s+стоит\s+выбирать|(?:not|never|don't|wouldn't|shouldn't|couldn't|won't)\s+(?:recommend|suggest|choose)|avoid)\s+(?:(?:компанию|сервис|магазин|the)\s+)?$/iu.test(before)
      || /^\s*[,—:-]?\s*(?:(?:is\s+)?not\s+recommended|не\s+(?:рекомендую|рекомендуем|советую|советуем))(?=\s|[.!?,]|$)/iu.test(after)
  })
}
const ambiguous=/(?:если|при условии|возможно|вместо|не только|не могу|не можем|не уверен|якобы|по словам|говорят|цитат|\bif\b|\bmight\b|\binstead\b|cannot|can't|not only|[«»“”"])/iu
const rankingHeader=/^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:рейтинг(?:\s+(?:компаний|сервисов|магазинов|вариантов))?|по убыванию|ranking|ranked(?:\s+(?:options|companies))?|лучшие (?:варианты|компании))(?:\*\*)?\s*:?\s*$/iu
function explicitRank(response:string,names:string[]):{rank:number;quote:string}|null{
 const lines=response.split(/\r?\n/),headers=lines.flatMap((line,index)=>rankingHeader.test(line)?[index]:[])
 // Multiple ranking sections are ambiguous. Narrative mentions of ranking are not headers.
 if(headers.length!==1)return null
 const entries:RegExpExecArray[]=[]
 for(const line of lines.slice(headers[0]+1)){
  if(!line.trim())continue
  const entry=/^\s*(\d{1,2})[.)]\s+(.+)$/.exec(line)
  if(!entry)break
  entries.push(entry)
 }
 if(entries.length<2||!entries.every((entry,index)=>Number(entry[1])===index+1))return null
 const matches=entries.filter(entry=>{
  // Rank belongs to the named list item, not a competitor mentioned in its description.
  const text=entry[2].replace(/\*/g,"").replace(/^(?:рекомендую|рекомендуем|советую|советуем|recommend|suggest|выбирайте|choose)\s+(?:(?:компанию|сервис|магазин|the)\s+)?/iu,"").trimStart()
  return names.some(name=>literalMention(text,name)===0)
 })
 if(matches.length!==1||ambiguous.test(matches[0][2])||negativeRu.test(matches[0][2])||negative.test(matches[0][2]))return null
 return {rank:Number(matches[0][1]),quote:matches[0][0]}
}
export function classifyRecommendation(response: string, names: string[]): RecommendationEvidence {
  const base={version:RECOMMENDATION_VERSION,rank:null,quote:null,rankQuote:null} as const
  if(!names.some(n=>literalMention(response,n)>=0))return {...base,label:"absent",reason:"Approved target absent"}
  // Clauses prevent a recommendation of another brand in an adjacent sentence
  // from leaking onto this target. Complex co-reference is deliberately unknown.
  const clauses=response.split(/(?:[.!?;]\s+|\n)/).filter(c=>names.some(n=>literalMention(c,n)>=0))
  let positiveCount=0,negativeCount=0,uncertain=false
  let positiveQuote:string|null=null,negativeQuote:string|null=null,uncertainQuote:string|null=null
  for(const clause of clauses){
    if(ambiguous.test(clause)){uncertain=true;uncertainQuote??=clause;continue}
    if(directNegative(clause,names)){negativeCount++;negativeQuote??=clause}
    else if(directPositive(clause,names)){positiveCount++;positiveQuote??=clause}
  }
  const quote=clauses[0]??null
  if(uncertain||(positiveCount&&negativeCount))return {...base,quote:uncertainQuote??quote,label:"unknown",reason:"Conditional, quoted or conflicting target context"}
  if(negativeCount)return {...base,quote:negativeQuote,label:"not_recommended",reason:"Explicit local negative recommendation"}
  // Numbering alone is not a rank. Require a ranking header and contiguous list.
  const ranking=explicitRank(response,names),rank=ranking?.rank??null,rankQuote=ranking?.quote??null
  if(positiveCount)return {...base,quote:positiveQuote,label:"recommended",rank,rankQuote,reason:"Explicit local positive recommendation"}
  // A rank is position evidence only; it does not by itself imply endorsement.
  return {...base,quote:rankQuote??quote,label:"mentioned",rank,rankQuote,reason:rank===null?"Mention without explicit endorsement":"Explicit ranking without an explicit endorsement"}
}
