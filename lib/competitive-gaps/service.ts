import { createHash,randomUUID } from "node:crypto"
import { z } from "zod"
import { prisma } from "../prisma"
import { mapHash,validateBusinessMap,assertReviewableMap } from "../questions/business-map"
import { readFactualAudit } from "../facts/journal"
import { createCompetitiveGapScope,competitiveGapReviewSchema,evaluateCompetitiveGap } from "../analysis/competitive-gap-evidence"

export const competitiveGapsEnabled=()=>process.env.COMPETITIVE_GAPS_ENABLED==="true"
export class GapConflict extends Error{}
const id=z.string().trim().min(1).max(150)
const storedReview=competitiveGapReviewSchema
const scopeSchema=z.object({version:z.literal("competitive-gap-scope-v1"),topic:z.string(),target:z.unknown(),competitor:z.unknown(),hash:z.string()}).strict()
const entrySchema=z.object({id,jobId:id,businessMapHash:z.string(),scope:scopeSchema,review:storedReview,recordedAt:z.string().datetime({offset:true}),actor:id,participantAttestation:z.literal(true)}).strict()
const registrySchema=z.object({version:z.literal("competitive-gap-registry-v1"),revision:z.number().int().nonnegative(),entries:z.array(entrySchema).max(100)}).strict()
export const gapOperationSchema=z.object({operation:z.literal("record-review"),revision:z.number().int().nonnegative(),scope:z.unknown(),participantAttestation:z.literal(true),review:competitiveGapReviewSchema.omit({scopeHash:true,reviewedAt:true,reviewerId:true}).strict()}).strict()
export type GapOperation=z.infer<typeof gapOperationSchema>
type Job={id:string;status:string;websiteUrl:string;competitors:string[];analysisSnapshot:unknown}
const competitorId=(name:string)=>`competitor:${createHash("sha256").update(name).digest("hex").slice(0,32)}`
function context(job:Job){
 if(job.status!=="COMPLETED")throw new GapConflict("Wait for completed audit")
 const snapshot=job.analysisSnapshot as {businessMap?:unknown;businessMapReview?:{state?:string;hash?:string};competitiveGaps?:unknown}|null
 const map=validateBusinessMap(snapshot?.businessMap);assertReviewableMap(map)
 const businessMapHash=mapHash(map)
 if(snapshot?.businessMapReview?.state!=="approved"||snapshot.businessMapReview.hash!==businessMapHash)throw new GapConflict("Current approved business map required")
 const facts=readFactualAudit(snapshot,businessMapHash)
 if(facts.businessMapHash!==businessMapHash)throw new GapConflict("Factual source registry scope is stale")
 const targets=map.entities.filter(entity=>entity.confidence==="supported"&&map.scope.some(scope=>scope.entityId===entity.id)).map(entity=>({id:entity.id,name:entity.name}))
 const competitors=[...new Set(job.competitors)].map(name=>({id:competitorId(name),name}))
 const captures=facts.sources.map(source=>({id:source.id,url:source.url,finalUrl:source.finalUrl,capturedAt:source.capturedAt,status:source.status,contentType:source.contentType,rawHash:source.rawHash,text:source.text,textHash:source.textHash,method:source.method}))
 return{snapshot,map,businessMapHash,targets,competitors,captures}
}
function registry(snapshot:unknown){const raw=(snapshot as {competitiveGaps?:unknown}|null)?.competitiveGaps;return raw===undefined?{version:"competitive-gap-registry-v1" as const,revision:0,entries:[] as z.infer<typeof entrySchema>[]} :registrySchema.parse(raw)}
function bindScope(raw:unknown,job:Job,ctx:ReturnType<typeof context>){
 let body=raw
 if(raw&&typeof raw==="object"&&!Array.isArray(raw)&&"hash"in raw){const {hash:stored,...rest}=raw;body=rest;const expected=createCompetitiveGapScope(body);if(stored!==expected.hash)throw new GapConflict("Saved gap scope hash changed")}
 const scope=createCompetitiveGapScope(body)
 if(!ctx.targets.some(target=>target.id===scope.target.id&&target.name===scope.target.name)||new URL(scope.target.origin).origin!==new URL(job.websiteUrl).origin)throw new GapConflict("Target is outside current approved job/site scope")
 if(!ctx.competitors.some(competitor=>competitor.id===scope.competitor.id&&competitor.name===scope.competitor.name))throw new GapConflict("Competitor is outside saved job participants")
 return scope
}
/** Admin-only projection includes captured source text for human inspection. Never expose this through a token report. */
export function readCompetitiveGapOperator(job:Job){
 const ctx=context(job),audit=registry(job.analysisSnapshot)
 return{audit,targets:ctx.targets,competitors:ctx.competitors,captures:ctx.captures,public:competitiveGapReportContext(job)}
}
/** Re-evaluates every entry against current server-loaded source text/hash/participant scope. */
export function competitiveGapReportContext(job:Job){
 let ctx:ReturnType<typeof context>,audit:ReturnType<typeof registry>
 try{ctx=context(job);audit=registry(job.analysisSnapshot)}catch{return{version:"competitive-gap-public-v1" as const,state:"unavailable" as const,revision:null,counts:null,entries:[],notes:["Тематические конкурентные пробелы: N/A — актуальный утверждённый scope или сохранённый контракт не подтверждён."]}}
 const latest=[...new Map(audit.entries.map(entry=>[entry.scope.hash,entry])).values()]
 const entries=latest.map(entry=>{
  try{
   if(entry.jobId!==job.id||entry.businessMapHash!==ctx.businessMapHash||entry.actor!==entry.review.reviewerId||entry.recordedAt!==entry.review.reviewedAt)throw new GapConflict("Stored job binding changed")
   const scope=bindScope(entry.scope,job,ctx)
   const result=evaluateCompetitiveGap(scope,ctx.captures,entry.review)
   const evidence=result.evidence.map(source=>({participantId:source.participantId,url:source.url,finalUrl:source.finalUrl,capturedAt:source.capturedAt}))
   return{id:entry.id,topic:scope.topic,state:result.state,action:result.action,evidence,notes:result.notes}
  }catch{return{id:entry.id,topic:null,state:"stale" as const,action:null,evidence:[],notes:["Тематический конкурентный пробел: N/A — участники или область сохранённой оценки изменились."]}}
 })
 const counts={historyEntries:audit.entries.length,registered:entries.length,limitedGaps:entries.filter(e=>e.state==="human-reviewed-limited-gap").length,noGapObserved:entries.filter(e=>e.state==="no-gap-observed").length,unresolved:entries.filter(e=>e.state==="unknown").length,unavailable:entries.filter(e=>["invalid","stale"].includes(e.state)).length}
 return{version:"competitive-gap-public-v1" as const,state:counts.unavailable?"partial" as const:"read" as const,revision:audit.revision,counts,entries,notes:entries.length?entries.flatMap(entry=>entry.notes):["Тематические конкурентные пробелы: N/A — ручные оценки выбранных источников не сохранены."]}
}
export async function applyCompetitiveGapReview(job:Job,input:GapOperation,actor:string){
 const ctx=context(job),audit=registry(job.analysisSnapshot)
 if(audit.revision!==input.revision||audit.entries.length>=100)throw new GapConflict("Registry revision/capacity changed; reload")
 const scope=bindScope(input.scope,job,ctx),recordedAt=new Date().toISOString()
 const review=storedReview.parse({...input.review,scopeHash:scope.hash,reviewedAt:recordedAt,reviewerId:actor})
 const evaluated=evaluateCompetitiveGap(scope,ctx.captures,review)
 if(["invalid","stale"].includes(evaluated.state))throw new GapConflict("Current captured source evidence or review does not match")
 const entry=entrySchema.parse({id:randomUUID(),jobId:job.id,businessMapHash:ctx.businessMapHash,scope,review,recordedAt,actor,participantAttestation:true})
 const next=registrySchema.parse({version:audit.version,revision:audit.revision+1,entries:[...audit.entries,entry]})
 // Whole relevant source registry CAS prevents capture deletion/edit between validation and commit.
 const sourceSnapshot=job.analysisSnapshot as {businessMap:unknown;businessMapReview:{hash:string};factualAudit:unknown}
 const count=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{competitiveGaps}',${JSON.stringify(next)}::jsonb) WHERE id=${job.id} AND status='COMPLETED' AND "websiteUrl"=${job.websiteUrl} AND "competitors"=${job.competitors}::text[] AND COALESCE(("analysisSnapshot"->'competitiveGaps'->>'revision')::integer,0)=${audit.revision} AND "analysisSnapshot"->'businessMap'=${JSON.stringify(sourceSnapshot.businessMap)}::jsonb AND "analysisSnapshot"->'businessMapReview'->>'state'='approved' AND "analysisSnapshot"->'businessMapReview'->>'hash'=${ctx.businessMapHash} AND "analysisSnapshot"->'factualAudit'=${JSON.stringify(sourceSnapshot.factualAudit)}::jsonb`
 if(count!==1)throw new GapConflict("Registry, source captures or job scope changed while saving")
 return readCompetitiveGapOperator({...job,analysisSnapshot:{...(job.analysisSnapshot as object),competitiveGaps:next}})
}
