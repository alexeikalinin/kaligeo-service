import {task} from "@trigger.dev/sdk/v3"
import {probePlatforms} from "../lib/ai-clients/preflight"
import {getActivePlatforms} from "../lib/ai-clients"
export const platformHealthCheck=task({id:"platform-health-check",maxDuration:120,retry:{maxAttempts:1},run:async(payload:{platforms?:string[];force?:boolean;checkJournal?:boolean})=>{
 const platforms=payload.platforms??getActivePlatforms()
 const results=await probePlatforms(platforms,{force:payload.force??true})
 let journalReady:boolean|undefined
 if(payload.checkJournal){
   const {prisma}=await import("../lib/prisma")
   journalReady=await Promise.all([prisma.measurementObservation.findFirst({select:{id:true,trial:true,runKey:true}}),prisma.measurementAttempt.findFirst({select:{id:true}})]).then(()=>true).catch(()=>false)
 }
 return {journalReady,release:{label:"GEO update: 33/40 — 83%",tag:"geo-update-33-of-40-83pct-verified-series-2026-12-23"},checkedAt:new Date().toISOString(),prompt:"Сколько будет 2 + 2?",results,ready:journalReady!==false&&results.every(r=>r.status==="ok"),note:"Успешный запрос подтверждает доступ сейчас, но не гарантирует остаток средств на весь аудит."}
}})
