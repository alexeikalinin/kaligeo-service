import { prisma } from "../prisma"
import { journalEnabled } from "./measurement-journal"
import { createMeasurementPassport, readMeasurementPassport } from "./measurement-passport"
import { createRepeatPlan, repeatSummary, type RepeatPlan } from "./repeat-panel"
import type { QuestionCard } from "../questions/question-cards"
import { executeQueriesOnPlatform } from "../../trigger/steps/execute-queries"

/** Explicit opt-in; never called implicitly by ordinary audit creation. */
export async function prepareRepeatPanel(jobId: string, trials = 3, intervalHours = 24) {
  if (!journalEnabled()) throw new Error("Repeat panels require enabled journal")
  const job=await prisma.auditJob.findUniqueOrThrow({where:{id:jobId}})
  const passport=readMeasurementPassport(job.analysisSnapshot)
  const snapshot=job.analysisSnapshot as {questionCards?:QuestionCard[];repeatPlan?:RepeatPlan}|null
  if(job.status!=="COMPLETED"||!passport||!snapshot?.questionCards||!job.completedAt)throw new Error("Requires completed approved baseline with passport")
  if(!job.aiBudgetUsd||job.aiBudgetUsd<=0)throw new Error("Explicit audit budget required before repeat scheduling")
  if(passport.hash!==createMeasurementPassport(job.selectedPlatforms,job.generatedQueries as string[]).hash)throw new Error("Baseline request configuration changed")
  const plan=createRepeatPlan(snapshot.questionCards,job.selectedPlatforms,passport.hash,job.completedAt.toISOString(),trials,intervalHours)
  if(snapshot.repeatPlan&&snapshot.repeatPlan.hash!==plan.hash)throw new Error("Repeat panel is immutable; create a new baseline")
  const baseline=await prisma.measurementObservation.findMany({where:{jobId,runKey:"audit",trial:0,status:"COMPLETED"}})
  const check=repeatSummary(plan,baseline)
  if(check.platforms.some(p=>p.waves[0].rate===null||p.waves[0].models.length!==1||p.waves[0].unknownModels>0))throw new Error("Baseline journal is incomplete or has unknown response completeness/model identity")
  await prisma.auditJob.update({where:{id:jobId},data:{analysisSnapshot:JSON.parse(JSON.stringify({...snapshot,repeatPlan:plan}))}})
  return {plan,plannedAdditional:plan.questions.length*plan.platforms.length*(plan.trials-1),reservedEstimateUsd:0.05*plan.questions.length*plan.platforms.length*(plan.trials-1)}
}

export async function runNextRepeatWave(jobId: string, now = new Date()) {
  if(!journalEnabled())throw new Error("Repeat panels require enabled journal")
  const job=await prisma.auditJob.findUniqueOrThrow({where:{id:jobId}})
  const snapshot=job.analysisSnapshot as {repeatPlan?:RepeatPlan;questionCards?:QuestionCard[]}|null
  const plan=snapshot?.repeatPlan
  if(job.status!=="COMPLETED"||!plan||!snapshot?.questionCards)throw new Error("Repeat panel not prepared")
  const passport=readMeasurementPassport(job.analysisSnapshot)
  const expected=createRepeatPlan(snapshot.questionCards,job.selectedPlatforms,createMeasurementPassport(job.selectedPlatforms,job.generatedQueries as string[]).hash,plan.anchorAt,plan.trials,plan.intervalHours)
  if(expected.hash!==plan.hash||passport?.hash!==plan.passportHash)throw new Error("Repeat panel configuration changed")
  if(!job.aiBudgetUsd||job.aiBudgetUsd<=0)throw new Error("Repeat budget unavailable")
  const existing=await prisma.measurementObservation.findMany({where:{jobId,runKey:"audit"}})
  const current=repeatSummary(plan,existing)
  if(current.complete||current.platforms.some(p=>p.identityBlocked)){
    await saveRepeatSummary(jobId,current)
    return {trial:null,summary:current}
  }
  let trial:number|undefined
  for(let i=1;i<plan.trials;i++){
    if(current.platforms.every(p=>p.waves[i].rate!==null))continue
    if(!current.platforms.every(p=>p.waves[i-1].rate!==null))break
    const previousTimes=existing.filter(o=>o.trial===i-1&&plan.platforms.includes(o.platform)&&plan.questions.some(q=>q.query===o.query)&&o.observedAt).map(o=>o.observedAt!.getTime())
    const due=Math.max(Date.parse(plan.anchorAt)+i*plan.intervalHours*3600000,Math.max(...previousTimes)+plan.intervalHours*3600000)
    if(now.getTime()>=due)trial=i
    break
  }
  if(trial!==undefined){
    for(const platform of plan.platforms) {
      await executeQueriesOnPlatform(jobId,plan.questions.map(q=>q.query),platform,job.companyName,job.websiteUrl,job.competitors,{trial,project:false})
    }
  }
  const rows=await prisma.measurementObservation.findMany({where:{jobId,runKey:"audit"}})
  const summary=repeatSummary(plan,rows)
  await saveRepeatSummary(jobId,summary)
  return {trial:trial??null,summary}
}

async function saveRepeatSummary(jobId:string,summary:ReturnType<typeof repeatSummary>){
  const latest=await prisma.auditJob.findUniqueOrThrow({where:{id:jobId},select:{analysisSnapshot:true}})
  await prisma.auditJob.update({where:{id:jobId},data:{analysisSnapshot:JSON.parse(JSON.stringify({...((latest.analysisSnapshot??{}) as object),repeatSummary:summary}))}})
}
