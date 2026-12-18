import { createHash, randomUUID } from "node:crypto"
import { z } from "zod"
import type { PublicPage } from "../analysis/public-page-fetch"
import type { BusinessMap } from "../questions/business-map"
const id = z.string().min(1).max(150)
const httpUrl = z.string().url().max(2000).refine(value => ["http:","https:"].includes(new URL(value).protocol), "HTTP(S) URL required")
const at = z.string().datetime({offset:true})
const review = { reviewerName:z.string().trim().min(2).max(150), rationale:z.string().trim().min(10).max(2000), humanAttestation:z.literal(true) }
const sourceSchema=z.object({id,url:httpUrl,finalUrl:httpUrl,capturedAt:at,status:z.number().int(),contentType:z.string(),rawHash:z.string(),text:z.string().max(100000),textHash:z.string(),method:z.literal("public-http-html-text-v1")})
const factSchema=z.object({id,version:z.number().int().positive(),entityId:id,predicate:z.string().trim().min(1).max(150),value:z.string().trim().min(1).max(2000),sourceId:id,sourceQuote:z.string().min(1).max(4000),validFrom:at,validUntil:at.nullable(),createdAt:at})
const factApprovalSchema=z.object({factId:id,factVersion:z.number().int().positive(),...review,actor:z.string(),at})
const answerSchema=z.object({kind:z.enum(["observation","query-result"]),id,hash:z.string(),platform:z.string(),query:z.string(),recordedAt:at,timeBasis:z.enum(["observation-time","projection-recorded-time"]),runKey:z.string(),trial:z.number().int().nonnegative(),links:z.array(z.object({url:httpUrl,origin:z.enum(["provider_citation","text_url"])})).max(200)})
const claimSchema=z.object({id,factId:id,factVersion:z.number().int().positive(),answer:answerSchema,quote:z.string().min(1).max(6000),start:z.number().int().nonnegative(),end:z.number().int().positive(),createdAt:at})
const claimReviewSchema=z.object({claimId:id,verdict:z.enum(["correct","contradicted","unresolved"]),...review,actor:z.string(),at})
const supportReviewSchema=z.object({claimId:id,sourceId:id,sourceQuote:z.string().min(1).max(4000),linkOrigin:z.enum(["provider_citation","text_url"]),linkUrl:httpUrl,verdict:z.enum(["supported","contradicted","unresolved"]),...review,actor:z.string(),at})
const eventSchema=z.object({id,operation:z.string(),actor:z.string(),at,reference:z.string()})
export const factualAuditSchema=z.object({version:z.literal("factual-audit-v1"),revision:z.number().int().nonnegative(),businessMapHash:z.string(),sources:z.array(sourceSchema).max(20),facts:z.array(factSchema).max(200),factApprovals:z.array(factApprovalSchema).max(200),claims:z.array(claimSchema).max(400),reviews:z.array(claimReviewSchema).max(1000),sourceReviews:z.array(supportReviewSchema).max(1000),events:z.array(eventSchema).max(1500)})
export type FactualAudit=z.infer<typeof factualAuditSchema>
const base={revision:z.number().int().nonnegative()}
export const factOperationSchema=z.discriminatedUnion("operation",[
 z.object({...base,operation:z.literal("capture-source"),url:httpUrl}),
 z.object({...base,operation:z.literal("draft-fact"),factId:id,entityId:id,predicate:z.string().trim().min(1).max(150),value:z.string().trim().min(1).max(2000),sourceId:id,sourceQuote:z.string().min(1).max(4000),validFrom:at,validUntil:at.nullable()}),
 z.object({...base,operation:z.literal("approve-fact"),factId:id,factVersion:z.number().int().positive(),...review}),
 z.object({...base,operation:z.literal("register-claim"),factId:id,factVersion:z.number().int().positive(),answerKind:z.enum(["observation","query-result"]),answerId:id,quote:z.string().min(1).max(6000),start:z.number().int().nonnegative(),end:z.number().int().positive()}),
 z.object({...base,operation:z.literal("review-claim"),claimId:id,verdict:z.enum(["correct","contradicted","unresolved"]),...review}),
 z.object({...base,operation:z.literal("review-source-support"),claimId:id,sourceId:id,sourceQuote:z.string().min(1).max(4000),verdict:z.enum(["supported","contradicted","unresolved"]),...review}),
])
export type FactOperation=z.infer<typeof factOperationSchema>
export const responseHash=(text:string)=>createHash("sha256").update(text).digest("hex")
export interface FactAnswer {kind:"observation"|"query-result";id:string;response:string;platform:string;query:string;recordedAt:Date;timeBasis:"observation-time"|"projection-recorded-time";runKey:string;trial:number;links:{url:string;origin:"provider_citation"|"text_url"}[]}
export function readFactualAudit(snapshot:unknown,mapHash=""):FactualAudit {
 const raw=(snapshot as {factualAudit?:unknown}|null)?.factualAudit
 if(raw===undefined)return{version:"factual-audit-v1",revision:0,businessMapHash:mapHash,sources:[],facts:[],factApprovals:[],claims:[],reviews:[],sourceReviews:[],events:[]}
 return factualAuditSchema.parse(raw)
}
export function captureFactSource(page:PublicPage,requestedUrl:string,now:Date){
 if(page.status<200||page.status>=300||page.headers["content-encoding"]&&page.headers["content-encoding"]!=="identity"||!/text\/(?:html|plain)|application\/xhtml\+xml/i.test(page.headers["content-type"]??""))throw Error("Source must be a successful uncompressed HTML/text response")
 const text=page.body.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi," ").replace(/<!--[\s\S]*?-->/g," ").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim()
 if(!text||text.length>100000)throw Error("Source has no bounded extractable text")
 return sourceSchema.parse({id:randomUUID(),url:requestedUrl,finalUrl:page.url,capturedAt:now.toISOString(),status:page.status,contentType:page.headers["content-type"],rawHash:responseHash(page.body),text,textHash:responseHash(text),method:"public-http-html-text-v1"})
}
function fact(a:FactualAudit,id:string,version:number){const found=a.facts.find(f=>f.id===id&&f.version===version);if(!found)throw Error("Fact version not found");return found}
export function approvedFact(a:FactualAudit,id:string,version:number){
 const f=fact(a,id,version)
 if(!a.factApprovals.some(r=>r.factId===id&&r.factVersion===version))throw Error("Fact version requires explicit approval")
 return f
}
export function currentFactVersions(a:FactualAudit){return a.facts.filter(f=>a.factApprovals.some(r=>r.factId===f.id&&r.factVersion===f.version)&&!a.facts.some(next=>next.id===f.id&&next.version>f.version&&a.factApprovals.some(r=>r.factId===next.id&&r.factVersion===next.version)))}
export function factAppliesAt(a:FactualAudit,f:FactualAudit["facts"][number],date:string){
 const time=Date.parse(date)
 if(time<Date.parse(f.validFrom)||f.validUntil&&time>=Date.parse(f.validUntil))return false
 return !a.facts.some(next=>next.id===f.id&&next.version>f.version&&Date.parse(next.validFrom)<=time&&(!next.validUntil||time<Date.parse(next.validUntil))&&a.factApprovals.some(r=>r.factId===next.id&&r.factVersion===next.version))
}
function claim(a:FactualAudit,id:string){const c=a.claims.find(c=>c.id===id);if(!c)throw Error("Claim not found");return c}
function sameUrl(a:string,b:string){try{const x=new URL(a),y=new URL(b);x.hash="";y.hash="";return x.href===y.href}catch{return false}}
/** Revalidate immutable captured evidence and review links when reading saved registries. */
export function assertFactualEvidenceBindings(a:FactualAudit){
 if(new Set(a.sources.map(source=>source.id)).size!==a.sources.length||new Set(a.facts.map(f=>JSON.stringify([f.id,f.version]))).size!==a.facts.length||new Set(a.claims.map(c=>c.id)).size!==a.claims.length)throw Error("Ambiguous factual evidence identity")
 for(const source of a.sources)if(responseHash(source.text)!==source.textHash||!(/^[a-f0-9]{64}$/).test(source.rawHash)||source.status<200||source.status>=300||!/text\/(?:html|plain)|application\/xhtml\+xml/i.test(source.contentType))throw Error("Captured factual source changed or is invalid")
 for(const f of a.facts){
  const source=a.sources.find(source=>source.id===f.sourceId)
  if(!source||!source.text.includes(f.sourceQuote)||f.validUntil&&Date.parse(f.validUntil)<=Date.parse(f.validFrom))throw Error("Fact source binding changed")
 }
 for(const approval of a.factApprovals)if(!a.facts.some(f=>f.id===approval.factId&&f.version===approval.factVersion))throw Error("Fact approval has no fact version")
 for(const c of a.claims)if(!a.facts.some(f=>f.id===c.factId&&f.version===c.factVersion)||c.end<=c.start||c.end-c.start!==c.quote.length)throw Error("Claim fact or span binding changed")
 for(const review of a.reviews)if(!a.claims.some(c=>c.id===review.claimId))throw Error("Review claim binding changed")
 for(const review of a.sourceReviews){
  const source=a.sources.find(source=>source.id===review.sourceId),c=a.claims.find(c=>c.id===review.claimId)
  if(!source||!c||!source.text.includes(review.sourceQuote)||!c.answer.links.some(link=>sameUrl(link.url,review.linkUrl)&&link.origin===review.linkOrigin)||!sameUrl(source.url,review.linkUrl)&&!sameUrl(source.finalUrl,review.linkUrl))throw Error("Source support binding changed")
 }
}
export function assertAnswerUnchanged(c:FactualAudit["claims"][number],answer:FactAnswer){
 const links=(values:FactAnswer["links"])=>JSON.stringify([...new Set(values.map(l=>JSON.stringify([l.url,l.origin])))].sort())
 if(c.end>answer.response.length||c.start>=c.end||c.answer.kind!==answer.kind||c.answer.id!==answer.id||c.answer.hash!==responseHash(answer.response)||answer.response.slice(c.start,c.end)!==c.quote||c.answer.platform!==answer.platform||c.answer.query!==answer.query||c.answer.recordedAt!==answer.recordedAt.toISOString()||c.answer.timeBasis!==answer.timeBasis||c.answer.runKey!==answer.runKey||c.answer.trial!==answer.trial||links(c.answer.links)!==links(answer.links))throw Error("Saved response changed; create a new claim")
}
export function applyFactOperation(a:FactualAudit,input:FactOperation,context:{actor:string;map:BusinessMap;answer?:FactAnswer;source?:FactualAudit["sources"][number];now?:Date}):FactualAudit {
 if(input.revision!==a.revision)throw Error("Revision conflict")
 assertFactualEvidenceBindings(a)
 if(a.events.length>=1500)throw Error("Factual audit capacity reached")
 const now=context.now??new Date(),date=now.toISOString(),next=structuredClone(a)
 let reference=""
 if(input.operation==="capture-source"){
  if(!context.source||context.source.url!==input.url)throw Error("Captured source required")
  if(a.sources.reduce((s,v)=>s+v.text.length,0)+context.source.text.length>500000)throw Error("Source text capacity reached")
  next.sources.push(context.source);reference=context.source.id
 }else if(input.operation==="draft-fact"){
  if(!context.map.entities.some(e=>e.id===input.entityId&&e.confidence==="supported")||!context.map.scope.some(s=>s.entityId===input.entityId))throw Error("Fact entity is outside approved business scope")
  const s=a.sources.find(s=>s.id===input.sourceId)
  if(!s||!s.text.includes(input.sourceQuote))throw Error("Fact source quote does not exist in the captured source")
  if(input.validUntil&&Date.parse(input.validUntil)<=Date.parse(input.validFrom))throw Error("Invalid fact validity interval")
  const versions=a.facts.filter(f=>f.id===input.factId)
  if(versions.some(f=>f.entityId!==input.entityId||f.predicate!==input.predicate))throw Error("A fact ID cannot change entity or predicate")
  const version=Math.max(0,...versions.map(f=>f.version))+1
  next.facts.push({id:input.factId,version,entityId:input.entityId,predicate:input.predicate,value:input.value,sourceId:input.sourceId,sourceQuote:input.sourceQuote,validFrom:input.validFrom,validUntil:input.validUntil,createdAt:date});reference=`${input.factId}:${version}`
 }else if(input.operation==="approve-fact"){
  fact(a,input.factId,input.factVersion)
  if(a.factApprovals.some(r=>r.factId===input.factId&&r.factVersion===input.factVersion))throw Error("Fact version already approved")
  next.factApprovals.push({factId:input.factId,factVersion:input.factVersion,reviewerName:input.reviewerName,rationale:input.rationale,humanAttestation:true,actor:context.actor,at:date});reference=`${input.factId}:${input.factVersion}`
 }else if(input.operation==="register-claim"){
  const f=approvedFact(a,input.factId,input.factVersion),answer=context.answer
  if(!answer||answer.kind!==input.answerKind||answer.id!==input.answerId)throw Error("Saved answer required")
  if(input.end<=input.start||input.end>answer.response.length||answer.response.slice(input.start,input.end)!==input.quote)throw Error("Claim quote/span does not match saved response")
  if(a.claims.some(c=>c.answer.kind===answer.kind&&c.answer.id===answer.id&&c.start===input.start&&c.end===input.end&&c.factId===input.factId&&c.factVersion===input.factVersion))throw Error("Claim already registered")
  if(!factAppliesAt(a,f,answer.recordedAt.toISOString()))throw Error("Fact version does not cover the saved answer date")
  const id=randomUUID()
  next.claims.push({id,factId:f.id,factVersion:f.version,answer:{kind:answer.kind,id:answer.id,hash:responseHash(answer.response),platform:answer.platform,query:answer.query,recordedAt:answer.recordedAt.toISOString(),timeBasis:answer.timeBasis,runKey:answer.runKey,trial:answer.trial,links:answer.links},quote:input.quote,start:input.start,end:input.end,createdAt:date});reference=id
 }else{
  const c=claim(a,input.claimId),answer=context.answer
  const f=approvedFact(a,c.factId,c.factVersion)
  if(!factAppliesAt(a,f,c.answer.recordedAt))throw Error("Fact version was superseded for this answer date; register a new claim")
  if(!answer)throw Error("Saved answer required")
  assertAnswerUnchanged(c,answer)
  const shared={claimId:c.id,reviewerName:input.reviewerName,rationale:input.rationale,humanAttestation:true as const,actor:context.actor,at:date}
  if(input.operation==="review-claim")next.reviews.push({...shared,verdict:input.verdict})
  else{
   const s=a.sources.find(s=>s.id===input.sourceId)
   if(!s||!s.text.includes(input.sourceQuote))throw Error("Support quote does not exist in the captured source")
   const link=answer.links.find(l=>sameUrl(l.url,s.url)||sameUrl(l.url,s.finalUrl))
   if(!link||!c.answer.links.some(l=>sameUrl(l.url,link.url)&&l.origin===link.origin))throw Error("Source URL is not linked by this saved answer; same-domain cooccurrence is insufficient")
   next.sourceReviews.push({...shared,sourceId:s.id,sourceQuote:input.sourceQuote,linkOrigin:link.origin,linkUrl:link.url,verdict:input.verdict})
  }
  reference=c.id
 }
 next.revision++;next.events.push({id:randomUUID(),operation:input.operation,actor:context.actor,at:date,reference})
 const parsed=factualAuditSchema.parse(next)
 assertFactualEvidenceBindings(parsed)
 return parsed
}
