import {createHash,randomUUID} from "node:crypto"
import {z} from "zod"
import {prisma} from "../prisma"

const date=z.string().datetime()
const event=z.object({type:z.enum(["claimed","delivery-error","accepted","retry-window-expired"]),at:date,token:z.string(),providerMessageId:z.string().optional()}).strict()
const deliverySchema=z.object({version:z.literal("confirmed-alert-delivery-v1"),marker:z.string(),messageHash:z.string(),idempotencyKey:z.string(),firstAttemptAt:date,retryUntil:date,leaseUntil:date,token:z.string(),status:z.enum(["sending","retryable","sent","needs-review"]),events:z.array(event).max(100)}).strict()
type Delivery=z.infer<typeof deliverySchema>
type Job={id:string;clientId:string|null;clientEmail:string;market:string;websiteUrl:string;analysisSnapshot:unknown}
const digest=(text:string)=>createHash("sha256").update(text).digest("hex")
const RETRY_WINDOW_MS=23*60*60*1000 // Below Resend's documented 24h retention. Never reset on retry.
const LEASE_MS=10*60*1000

/** One owner via snapshot CAS; provider key covers crash-after-send within the bounded retry window.
 * Expired/ambiguous delivery requires operator review, never a fresh key or an exactly-once claim.
 */
export async function deliverConfirmedAlert(job:Job,marker:string,message:unknown,send:(key:string)=>Promise<string>,now=new Date()){
 if(job.analysisSnapshot!==null&&(typeof job.analysisSnapshot!=="object"||Array.isArray(job.analysisSnapshot)))return false
 const snapshot=(job.analysisSnapshot??{}) as Record<string,unknown>
 if(snapshot.confirmedDropNotification===marker)return false
 const messageHash=digest(JSON.stringify(message)),key=`geo-confirmed-drop/${digest(JSON.stringify([job.id,job.clientId,job.clientEmail,job.market,job.websiteUrl,marker,messageHash]))}`
 const prior=snapshot.confirmedDropDelivery===undefined?null:deliverySchema.safeParse(snapshot.confirmedDropDelivery)
 if(prior&&!prior.success)return false
 const old=prior?.success?prior.data:null
 if(old&&(old.marker!==marker||old.messageHash!==messageHash||old.idempotencyKey!==key||old.status==="sent"||old.status==="needs-review"||old.events.length>=98))return false
 if(old&&old.status==="sending"&&Date.parse(old.leaseUntil)>now.getTime())return false
 const token=randomUUID(),at=now.toISOString()
 let next:Delivery={version:"confirmed-alert-delivery-v1",marker,messageHash,idempotencyKey:key,firstAttemptAt:old?.firstAttemptAt??at,retryUntil:old?.retryUntil??new Date(now.getTime()+RETRY_WINDOW_MS).toISOString(),leaseUntil:new Date(now.getTime()+LEASE_MS).toISOString(),token,status:"sending",events:[...(old?.events??[]),{type:"claimed",at,token}]}
 const expired=old&&Date.parse(old.retryUntil)<=now.getTime()
 if(expired)next={...next,status:"needs-review",events:[...next.events,{type:"retry-window-expired",at,token}]}
 const saved=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{confirmedDropDelivery}',${JSON.stringify(next)}::jsonb) WHERE id=${job.id} AND status='COMPLETED' AND "emailOptOut"=false AND "subscriptionTier" IN ('MONITOR_START','MONITOR_PRO','MONITOR_AGENT') AND "subscriptionActiveUntil">NOW() AND (source IS NULL OR source<>'qa-acceptance') AND "clientEmail"=${job.clientEmail} AND "clientId" IS NOT DISTINCT FROM ${job.clientId} AND market=${job.market} AND "websiteUrl"=${job.websiteUrl} AND COALESCE("analysisSnapshot",'{}'::jsonb)=${JSON.stringify(snapshot)}::jsonb`
 if(saved!==1||expired)return false
 async function finish(status:"sent"|"retryable",providerMessageId?:string){
  const finished=new Date().toISOString()
  next={...next,status,leaseUntil:finished,events:[...next.events,{type:status==="sent"?"accepted":"delivery-error",at:finished,token,...(providerMessageId?{providerMessageId}:{})}]}
  const patch={confirmedDropDelivery:next,...(status==="sent"?{confirmedDropNotification:marker}:{})}
  const count=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=COALESCE("analysisSnapshot",'{}'::jsonb)||${JSON.stringify(patch)}::jsonb WHERE id=${job.id} AND "analysisSnapshot"->'confirmedDropDelivery'->>'token'=${token} AND "analysisSnapshot"->'confirmedDropDelivery'->>'status'='sending'`
  if(count!==1)throw Error("Alert delivery ownership changed; provider outcome requires reconciliation")
 }
 try{
  const providerMessageId=await send(key)
  if(!providerMessageId)throw Error("Provider acceptance ID missing")
  await finish("sent",providerMessageId)
  return true
 }catch{
  // Errors can be ambiguous after network delivery. Same message/key only, within original window.
  try{await finish("retryable")}catch{/* Retain the original sending lease if persistence is unavailable. */}
  throw Error("Alert delivery not confirmed; bounded idempotent retry required")
 }
}
