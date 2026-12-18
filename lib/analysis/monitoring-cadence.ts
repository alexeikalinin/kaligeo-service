import { z } from "zod"

const date=z.string().datetime({offset:true})
const rate=z.number().min(0).max(1)
const cadenceSchema=z.object({panel:z.object({before:rate,after:rate}).strict().optional(),version:z.literal("monitoring-cadence-v1"),frequency:z.enum(["weekly","monthly","quarterly"]).optional(),attemptId:z.string().uuid(),state:z.enum(["running","completed","partial","failed"]),startedAt:date,finishedAt:date.nullable(),nextAttemptAt:date,lastSuccessfulAt:date.nullable(),policy:z.literal("paid-period-midpoint-v1").optional(),periodStart:date.optional(),periodEnd:date.optional()}).strict().refine(value=>Date.parse(value.nextAttemptAt)>Date.parse(value.startedAt)&&(!value.finishedAt||Date.parse(value.finishedAt)>=Date.parse(value.startedAt))&&(value.state==="running"?value.finishedAt===null:value.finishedAt!==null),"Invalid cadence chronology").refine(value=>!value.policy&&!value.periodStart&&!value.periodEnd||value.policy==="paid-period-midpoint-v1"&&!!value.periodStart&&!!value.periodEnd&&Date.parse(value.periodStart)<=Date.parse(value.startedAt)&&Date.parse(value.startedAt)<Date.parse(value.periodEnd)&&value.nextAttemptAt===value.periodEnd,"Invalid paid-period cadence")
export type MonitoringCadence=z.infer<typeof cadenceSchema>
interface CadenceJob {recurringFrequency:string|null;completedAt:Date|null;analysisSnapshot:unknown;paidAt?:Date|null;subscriptionActiveUntil?:Date|null}
const days:Record<string,number>={weekly:7,monthly:30,quarterly:90}

/** Legacy followUpSentAt belongs to follow-up mail/rerun workflows, not a spot-check attempt. */
export function monitoringCadenceClaim(job:CadenceJob,now:Date,attemptId:string){
 const interval=days[job.recurringFrequency??""]
 if(!interval||!job.completedAt||!Number.isFinite(job.completedAt.getTime())||!Number.isFinite(now.getTime()))return null
 const raw=(job.analysisSnapshot as {monitoringCadence?:unknown}|null)?.monitoringCadence
 const parsed=raw==null?null:cadenceSchema.safeParse(raw)
 if(parsed&&!parsed.success)return null
 const previous=parsed?.success?parsed.data:null
 // Full audits recur monthly. The optional short check runs once inside the
 // paid period, rather than becoming due after that same period has expired.
 if(job.recurringFrequency==="monthly"&&(job.paidAt!==undefined||job.subscriptionActiveUntil!==undefined)){
  const start=job.paidAt?.getTime(),end=job.subscriptionActiveUntil?.getTime(),at=now.getTime()
  if(job.recurringFrequency!=="monthly"||start===undefined||end===undefined||!Number.isFinite(start)||!Number.isFinite(end)||start>=end||at<start||at>=end)return null
  if(previous&&Date.parse(previous.startedAt)>=start)return null
  const dueAt=Math.max(job.completedAt.getTime(),start+(end-start)/2,previous&&!previous.policy?Date.parse(previous.nextAttemptAt):0)
  if(at<dueAt)return null
  const next=cadenceSchema.parse({version:"monitoring-cadence-v1",frequency:"monthly",policy:"paid-period-midpoint-v1",periodStart:new Date(start).toISOString(),periodEnd:new Date(end).toISOString(),attemptId,state:"running",startedAt:now.toISOString(),finishedAt:null,nextAttemptAt:new Date(end).toISOString(),lastSuccessfulAt:previous?.lastSuccessfulAt??null})
  return{expected:raw??null,next,cycleKey:`cadence:${attemptId}`}
 }
 // On a frequency change, measure the new interval from the last actual attempt.
 // Legacy records without frequency keep their saved cooldown rather than inventing one.
 const dueAt=previous?previous.frequency&&previous.frequency!==job.recurringFrequency?Date.parse(previous.startedAt)+interval*86400000:Date.parse(previous.nextAttemptAt):job.completedAt.getTime()+interval*86400000
 if(now.getTime()<dueAt)return null
 const next=cadenceSchema.parse({version:"monitoring-cadence-v1",frequency:job.recurringFrequency,attemptId,state:"running",startedAt:now.toISOString(),finishedAt:null,nextAttemptAt:new Date(now.getTime()+interval*86400000).toISOString(),lastSuccessfulAt:previous?.lastSuccessfulAt??null})
 return{expected:raw??null,next,cycleKey:`cadence:${attemptId}`}
}

/** Attempt cooldown is separate from successful measurement time, including partial/failure outcomes. */
export function finishMonitoringCadence(claim:MonitoringCadence,outcome:"completed"|"partial"|"failed",now:Date){
 return cadenceSchema.parse({...claim,state:outcome,finishedAt:now.toISOString(),lastSuccessfulAt:outcome==="completed"?now.toISOString():claim.lastSuccessfulAt})
}

export function completedMonitoringMeasurement(result:{coverage:number;alertLevel:string;panelBaselineRate:number|null;panelCurrentRate:number|null}){
 return result.coverage===1&&["ok","needs_confirmation"].includes(result.alertLevel)&&[result.panelBaselineRate,result.panelCurrentRate].every(rate=>rate!==null&&Number.isFinite(rate)&&rate>=0&&rate<=1)
}

export function completedPanel(snapshot:unknown){
 const result=cadenceSchema.safeParse((snapshot as {monitoringCadence?:unknown}|null)?.monitoringCadence)
 if(result.success&&result.data.state==="completed"&&result.data.finishedAt&&result.data.panel)
  return {...result.data.panel,at:result.data.finishedAt}
}
