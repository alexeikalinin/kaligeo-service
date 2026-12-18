import { createHash } from "node:crypto"
import { z } from "zod"
const hash=(text:string)=>createHash("sha256").update(text).digest("hex")
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const id=z.string().trim().min(1).max(150)
const at=z.string().datetime({offset:true})
const url=z.string().url().refine(value=>{const u=new URL(value);return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password&&!u.hash},"Uncredentialed HTTP(S) URL without fragment required")
const captureSchema=z.object({id,url,finalUrl:url,capturedAt:at,status:z.number().int().min(200).max(299),contentType:z.string().regex(/text\/(?:html|plain)|application\/xhtml\+xml/i),rawHash:digest,text:z.string().min(1).max(100000),textHash:digest,method:z.literal("public-http-html-text-v1")}).strict()
export type GapSourceCapture=z.infer<typeof captureSchema>
const participant=z.object({id,name:z.string().trim().min(1).max(300),origin:url,sourceIds:z.array(id).min(1).max(20)}).strict()
const scopeSchema=z.object({version:z.literal("competitive-gap-scope-v1"),topic:z.string().trim().min(1).max(500),target:participant.extend({actionSourceId:id}).strict(),competitor:participant}).strict()
const reference=z.object({sourceId:id,textHash:digest,rawHash:digest,capturedAt:at}).strict()
const quote=reference.extend({start:z.number().int().nonnegative(),end:z.number().int().positive(),quote:z.string().min(1).max(4000)}).strict()
export const competitiveGapReviewSchema=z.object({version:z.literal("competitive-gap-review-v1"),scopeHash:digest,reviewedAt:at,reviewerId:id,humanAttestation:z.literal(true),rationale:z.string().trim().min(20).max(4000),competitorSupport:z.array(quote).min(1).max(20),targetReview:z.object({result:z.enum(["not-observed-in-selected-captures","observed","unresolved"]),captures:z.array(reference).min(1).max(20),coverageRationale:z.string().trim().min(20).max(4000)}).strict()}).strict()
export type CompetitiveGapReview=z.infer<typeof competitiveGapReviewSchema>
const canonical=(value:unknown):string=>value===null||typeof value!=="object"?JSON.stringify(value):Array.isArray(value)?`[${value.map(canonical).join(",")}]`:`{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>`${JSON.stringify(key)}:${canonical(v)}`).join(",")}}`
function unique(ids:string[]){return new Set(ids).size===ids.length}
/** Caller freezes the topic and selected captures before recording a human review. */
export function createCompetitiveGapScope(raw:unknown){
 const scope=scopeSchema.parse(raw)
 if(scope.target.id===scope.competitor.id||new URL(scope.target.origin).origin===new URL(scope.competitor.origin).origin)throw Error("Distinct target and competitor required")
 for(const p of [scope.target,scope.competitor]){
  if(new URL(p.origin).href!==new URL(p.origin).origin+"/")throw Error("Participant origin must have no path/query")
  if(!unique(p.sourceIds))throw Error("Duplicate selected source")
  p.sourceIds.sort()
 }
 if(!scope.target.sourceIds.includes(scope.target.actionSourceId))throw Error("Action URL must be explicitly selected from target captures")
 if(scope.target.sourceIds.some(source=>scope.competitor.sourceIds.includes(source)))throw Error("Capture cannot represent both participants")
 return {...scope,hash:hash(canonical(scope))}
}
export interface CompetitiveGapResult {
 version:"competitive-gap-evidence-v1"
 state:"human-reviewed-limited-gap"|"no-gap-observed"|"unknown"|"stale"|"invalid"
 scopeHash:string|null
 evidence:{participantId:string;url:string;finalUrl:string;capturedAt:string;rawHash:string;textHash:string;quote?:string;start?:number;end?:number}[]
 action:null|{url:string;change:string;expectedGeoMetric:"discovery-mention-rate";effect:"hypothesis";verification:string}
 notes:string[]
}
/** Pure read-time evaluation. Does not fetch, infer topics, or promote URL co-occurrence to support. */
export function evaluateCompetitiveGap(rawScope:unknown,rawCaptures:unknown,rawReview:unknown):CompetitiveGapResult{
 const result:CompetitiveGapResult={version:"competitive-gap-evidence-v1",state:"unknown",scopeHash:null,evidence:[],action:null,notes:[]}
 const fail=(state:CompetitiveGapResult["state"],reason:string)=>({...result,state,evidence:[],action:null,notes:[`Тематический конкурентный пробел: N/A — ${reason}`]})
 let scope:ReturnType<typeof createCompetitiveGapScope>,captures:GapSourceCapture[],review:CompetitiveGapReview
 try{
  let body=rawScope,storedHash:unknown
  if(rawScope&&typeof rawScope==="object"&&!Array.isArray(rawScope)&&"hash" in rawScope){const {hash,...rest}=rawScope;storedHash=hash;body=rest}
  scope=createCompetitiveGapScope(body);result.scopeHash=scope.hash
  if(storedHash!==undefined&&storedHash!==scope.hash)return fail("stale","hash сохранённого scope не совпадает с содержимым")
  captures=z.array(captureSchema).max(40).parse(rawCaptures)}catch{return fail("invalid","невалидный контракт темы, участников или сохранённых источников")}
 if(!unique(captures.map(c=>c.id)))return fail("invalid","неоднозначные идентификаторы источников")
 if(!rawReview)return fail("unknown","ручная оценка поддержки темы и выбранных страниц клиента отсутствует")
 try{review=competitiveGapReviewSchema.parse(rawReview)}catch{return fail("invalid","ручная оценка не имеет полного подтверждения, цитат или provenance")}
 if(review.scopeHash!==scope.hash)return fail("stale","тема, участники или выбранные источники изменились")
 const selected=[...scope.target.sourceIds,...scope.competitor.sourceIds]
 for(const sourceId of selected){
  const source=captures.find(c=>c.id===sourceId)
  if(!source)return fail("stale","выбранный источник отсутствует")
  const owner=scope.target.sourceIds.includes(sourceId)?scope.target:scope.competitor
  if(hash(source.text)!==source.textHash||new URL(source.url).origin!==new URL(owner.origin).origin||new URL(source.finalUrl).origin!==new URL(owner.origin).origin)return fail("stale","содержимое или область участника не совпадают со снимком")
  if(Date.parse(source.capturedAt)>Date.parse(review.reviewedAt))return fail("stale","оценка предшествует источнику")
 }
 const same=(ref:z.infer<typeof reference>)=>{const source=captures.find(c=>c.id===ref.sourceId);return source&&source.textHash===ref.textHash&&source.rawHash===ref.rawHash&&source.capturedAt===ref.capturedAt?source:null}
 if(!unique(review.targetReview.captures.map(c=>c.sourceId))||canonical([...review.targetReview.captures.map(c=>c.sourceId)].sort())!==canonical(scope.target.sourceIds))return fail("invalid","ручная оценка не покрывает весь выбранный набор клиента")
 for(const ref of review.targetReview.captures)if(!same(ref))return fail("stale","проверенные источники клиента изменились")
 if(!unique(review.competitorSupport.map(c=>JSON.stringify([c.sourceId,c.start,c.end]))))return fail("invalid","повторяющееся доказательство конкурента")
 for(const ref of review.competitorSupport){
  const source=same(ref)
  if(!scope.competitor.sourceIds.includes(ref.sourceId)||!source||ref.end<=ref.start||source.text.slice(ref.start,ref.end)!==ref.quote)return fail("stale","цитата поддержки темы у конкурента или её provenance изменились")
  result.evidence.push({participantId:scope.competitor.id,url:source.url,finalUrl:source.finalUrl,capturedAt:source.capturedAt,rawHash:source.rawHash,textHash:source.textHash,quote:ref.quote,start:ref.start,end:ref.end})
 }
 for(const ref of review.targetReview.captures){const source=same(ref)!;result.evidence.push({participantId:scope.target.id,url:source.url,finalUrl:source.finalUrl,capturedAt:source.capturedAt,rawHash:source.rawHash,textHash:source.textHash})}
 if(review.targetReview.result==="unresolved")return fail("unknown","ручная проверка темы на выбранных страницах клиента не разрешена")
 result.state=review.targetReview.result==="observed"?"no-gap-observed":"human-reviewed-limited-gap"
 result.notes=[`Тема «${scope.topic}»: ручная оценка только явно выбранных сохранённых страниц. Отсутствие наблюдения в них не доказывает отсутствие темы на всём сайте, семантическое превосходство конкурента или причину AI-видимости.`,"Поддержка темы установлена человеком по цитате, не совместным появлением URL и бренда. Независимость проверяющего и качество разметки требуют отдельной приёмки."]
 if(result.state==="human-reviewed-limited-gap")result.action={url:captures.find(c=>c.id===scope.target.actionSourceId)!.url,change:`Проверить релевантность темы «${scope.topic}» выбранной странице клиента и необходимость доказательного ответа. Не копировать утверждения конкурента без проверки применимости.`,expectedGeoMetric:"discovery-mention-rate",effect:"hypothesis",verification:"Повторно вручную проверить выбранные страницы после согласованного изменения; затем выполнить независимую сопоставимую GEO-панель. Рост и срок эффекта не гарантируются."}
 return result
}
