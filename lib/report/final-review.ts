import {literalMention} from "../analysis/entity-visibility"
import {isBrandQuestion} from "../analysis/query-methodology"
import {isCompetitorCategory} from "../analysis/competitor-names"
import type {CompetitorEntry} from "../analysis/competitor-matrix"
import type {BusinessMap} from "../questions/business-map"

export type Candidate=CompetitorEntry & {quote:string;sample:string}
export type FinalReview={state:"pending"|"approved";candidates:Candidate[];sources:Record<string,string>;summary:string;actions:string[];revision:number;approvedAt?:string}
export function reviewOf(value:unknown){
 return (value as {finalReview?:FinalReview}|null)?.finalReview
}
export function candidatesForReview(matrix:CompetitorEntry[],rows:{query:string;response:string;platform:string}[],map:BusinessMap,company:string){
 const key=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,"")
 const excluded=new Set([company,...map.entities.flatMap(e=>[e.name,...(e.aliases??[])]),...map.geography.map(g=>g.name)].map(key))
 const result:Candidate[]=[]
 for(const item of matrix){
  const name=item.name.trim(),k=key(name)
  if(k.length<2||name.length>90||excluded.has(k)||isCompetitorCategory(name)||/^(магазин|маркетплейс|интернет-магазин|производитель|продавец|другое|нет)$/i.test(name))continue
  const hits=rows.filter(r=>!isBrandQuestion(r.query)&&literalMention(r.response,name)>=0)
  if(!hits.length)continue
  excluded.add(k)
  const first=hits[0],at=literalMention(first.response,name)
  result.push({name,mentionCount:hits.length,platforms:[...new Set(hits.map(r=>r.platform))],queries:[...new Set(hits.map(r=>r.query))],sample:first.query,quote:first.response.slice(Math.max(0,at-95),at+155)})
 }
 return result.sort((a,b)=>b.mentionCount-a.mentionCount).slice(0,25)
}
export function checkedMatrix(review:FinalReview){
 const hosts=new Set<string>()
 return review.candidates.filter(c=>Object.hasOwn(review.sources,c.name)).map(({name,mentionCount,queries,platforms})=>{
  const url=new URL(review.sources[name])
  const host=url.hostname.replace(/^www\./,"")
  if(url.protocol!=="https:"||!host.includes(".")||url.username||url.password||hosts.has(host))throw Error("Проверьте адреса и дубли конкурентов")
  hosts.add(host)
  return {name,mentionCount,queries,platforms}
 })
}

// Recover domains skipped by the model. Each is still only a candidate, never an approved competitor.
export function draftWithDomains(job:{analysisSnapshot:unknown;companyName:string;websiteUrl:string;queryResults:{query:string;response:string;platform:string}[]}){
 const draft=reviewOf(job.analysisSnapshot)
 if(!draft||draft.state!=="pending")return draft
 const map=(job.analysisSnapshot as {businessMap:BusinessMap}).businessMap
 const own=new URL(job.websiteUrl).hostname.replace(/^www\./,"")
 const names=new Set<string>()
 // A quote is a candidate for review, never proof of a competing offer.
 const quoted=new Map<string,{name:string;count:number}>()
 for(const row of job.queryResults){
  if(isBrandQuestion(row.query))continue
  const seen=new Set<string>()
  for(const match of row.response.matchAll(/«([^«»\n]{2,45})»|\*\*([^*\n]{2,45})\*\*/gu)){
   const name=(match[1]??match[2]).trim().replace(/^[«"]|[»":]$/gu,"").trim()
   if(!/^[\p{Lu}\d][\p{L}\d .&+-]{1,39}$/u.test(name)||name.split(/\s+/u).length>4)continue
   const key=name.toLowerCase()
   if(seen.has(key))continue
   seen.add(key)
   const item=quoted.get(key)??{name,count:0}
   item.count++
   quoted.set(key,item)
  }
  for(const m of row.response.matchAll(/\b([a-z0-9][a-z0-9-]{1,61}\.by)\b/gi)){
   const host=m[1].toLowerCase()
   if(host!==own&&!draft.candidates.some(c=>c.name.toLowerCase().replace(/\.by$/,"")===host.slice(0,-3)))names.add(host)
  }
 }
 for(const item of [...quoted.values()].filter(item=>item.count>=2).sort((a,b)=>b.count-a.count).slice(0,20))names.add(item.name)
 const extra=Array.from(names).sort().map(name=>({name,platforms:[],queries:[],mentionCount:0}))
 const candidates=candidatesForReview([...draft.candidates,...extra],job.queryResults,map,job.companyName)
 return {...draft,candidates}
}
