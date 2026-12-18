import {jobLabel} from "../job-label"
import {getMarketConfig,type Market} from "../market"
import { prisma } from "../prisma"
export async function notifyReviewReady(jobId:string,stage:"businessMap"|"questions"|"survey"|"report",version:string,companyName:string,market:Market,createdAt?:Date){
 const config=getMarketConfig(market),appUrl=config.appUrl
 const token=process.env.ADMIN_TELEGRAM_BOT_TOKEN,chat=process.env.ADMIN_TELEGRAM_CHAT_ID
 const entry={version,state:token&&chat?"sending":"unconfigured",at:new Date().toISOString()}
 const claimed=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set(COALESCE("analysisSnapshot",'{}'::jsonb),'{reviewNotifications}',COALESCE("analysisSnapshot"->'reviewNotifications','{}'::jsonb)||jsonb_build_object(${stage}::text,${JSON.stringify(entry)}::jsonb)) WHERE id=${jobId} AND (COALESCE("analysisSnapshot"->'reviewNotifications'->${stage}::text->>'version','')<>${version} OR "analysisSnapshot"->'reviewNotifications'->${stage}::text->>'state' IN ('failed','unconfigured') OR ("analysisSnapshot"->'reviewNotifications'->${stage}::text->>'state'='sending' AND ("analysisSnapshot"->'reviewNotifications'->${stage}::text->>'at')::timestamptz < NOW()-INTERVAL '5 minutes'))`
 if(!claimed||!token||!chat)return
 let state="failed"
 try{
 const url=new URL(stage==="survey"?`/admin/jobs/${jobId}`:"/admin/question-review",appUrl)
 if(stage!=="survey")url.searchParams.set("job",jobId)
 const action=stage==="report"?"3 из 3 · Проверьте отчёт до отправки":{businessMap:"1 из 2 · Утвердите карту бизнеса", questions:"2 из 2 · Утвердите вопросы",survey:"Опрос ИИ начался · действий не требуется"}[stage].replace("из 2",market==="by"?"из 3":"из 2")
 const text=[action,jobLabel(jobId,createdAt),companyName,`Контур: ${new URL(config.landingUrl).hostname}`,url.toString()].join("\n")
 const r=await fetch(`https://api.telegram.org/bot${token}/sendMessage`,{method:"POST",headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(10000),body:JSON.stringify({chat_id:chat,text,link_preview_options:{is_disabled:true}})})
 const body=await r.json();if(r.ok&&body.ok)state="sent"
 }catch{}
 const result={version,state,at:new Date().toISOString()}
 await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set("analysisSnapshot",ARRAY['reviewNotifications',${stage}::text],${JSON.stringify(result)}::jsonb) WHERE id=${jobId} AND "analysisSnapshot"->'reviewNotifications'->${stage}::text->>'version'=${version}`
}
