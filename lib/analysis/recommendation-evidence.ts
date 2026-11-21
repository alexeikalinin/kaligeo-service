import { literalMention } from "./entity-visibility"
export const RECOMMENDATION_VERSION = "recommendation-rules-v1"
export type RecommendationLabel = "absent" | "recommended" | "not_recommended" | "mentioned" | "unknown"
export interface RecommendationEvidence {
  version: typeof RECOMMENDATION_VERSION
  label: RecommendationLabel
  rank: number | null
  quote: string | null
  reason: string
}
const positive=/(?:рекомендую|рекомендуем|советую|советуем|recommend|suggest|выбирайте|choose)\s+(?:(?:компанию|сервис|магазин|the)\s+)?$/iu
function directPositive(clause:string,names:string[]) {
  return names.some(name=>{
    const index=literalMention(clause,name)
    if(index<0)return false
    const prefix=clause.slice(0,index).replace(/\*/g, "")
    return positive.test(prefix)
  })
}
const negative=/(?:не\s+(?:рекомендую|рекомендуем|советую|советуем)|не\s+стоит\s+выбирать|not\s+recommended|(?:do\s+not|don't)\s+recommend|avoid)\b/iu
// Cyrillic boundary after a word must not use JS \b (ASCII semantics).
const negativeRu=/(?:не\s+(?:рекомендую|рекомендуем|советую|советуем)|не\s+стоит\s+выбирать)(?=\s|[,:.!?]|$)/iu
function directNegative(clause:string,names:string[]) {
  return names.some(name=>{
    const index=literalMention(clause,name)
    if(index<0)return false
    const before=clause.slice(0,index).replace(/\*/g, "")
    const after=clause.slice(index+name.length).replace(/\*/g, "")
    return /(?:не\s+(?:рекомендую|рекомендуем|советую|советуем)|не\s+стоит\s+выбирать|(?:do\s+not|don't)\s+recommend|avoid)\s+(?:(?:компанию|сервис|магазин|the)\s+)?$/iu.test(before)
      || /^\s*[,—:-]?\s*(?:(?:is\s+)?not\s+recommended|не\s+(?:рекомендую|рекомендуем|советую|советуем))(?=\s|[.!?,]|$)/iu.test(after)
  })
}
const ambiguous=/(?:если|при условии|возможно|вместо|не только|не могу|не можем|не уверен|якобы|по словам|говорят|цитат|\bif\b|\bmight\b|\binstead\b|cannot|can't|not only|[«»“”"])/iu
export function classifyRecommendation(response: string, names: string[]): RecommendationEvidence {
  const base={version:RECOMMENDATION_VERSION,rank:null,quote:null} as const
  if(!names.some(n=>literalMention(response,n)>=0))return {...base,label:"absent",reason:"Approved target absent"}
  // Clauses prevent a recommendation of another brand in an adjacent sentence
  // from leaking onto this target. Complex co-reference is deliberately unknown.
  const clauses=response.split(/(?:[.!?;]\s+|\n)/).filter(c=>names.some(n=>literalMention(c,n)>=0))
  let positiveCount=0,negativeCount=0,uncertain=false
  for(const clause of clauses){
    if(ambiguous.test(clause)){uncertain=true;continue}
    if(directNegative(clause,names))negativeCount++
    else if(directPositive(clause,names))positiveCount++
  }
  const quote=clauses[0]??null
  if(uncertain||(positiveCount&&negativeCount))return {...base,quote,label:"unknown",reason:"Conditional, quoted or conflicting target context"}
  if(negativeCount)return {...base,quote,label:"not_recommended",reason:"Explicit local negative recommendation"}
  // Numbering alone is not a rank. Require a ranking header and contiguous list.
  const lines=response.split(/\r?\n/)
  const header=lines.findIndex(l=>/(?:рейтинг|по убыванию|ranking|ranked|лучшие варианты|лучшие компании)/iu.test(l))
  let rank:number|null=null
  if(header>=0){
    const entries=lines.slice(header+1).map(l=>/^\s*(\d{1,2})[.)]\s+(.+)$/.exec(l)).filter((m):m is RegExpExecArray=>m!==null)
    if(entries.length>=2&&entries.every((m,i)=>Number(m[1])===i+1)){
      const matches=entries.filter(m=>names.some(n=>literalMention(m[2],n)>=0))
      if(matches.length===1&&!ambiguous.test(matches[0][2])&&!negativeRu.test(matches[0][2])&&!negative.test(matches[0][2]))rank=Number(matches[0][1])
    }
  }
  if(positiveCount)return {...base,quote,label:"recommended",rank,reason:"Explicit local positive recommendation"}
  // A rank is position evidence only; it does not by itself imply endorsement.
  return {...base,quote,label:"mentioned",rank,reason:rank===null?"Mention without explicit endorsement":"Explicit ranking without an explicit endorsement"}
}
