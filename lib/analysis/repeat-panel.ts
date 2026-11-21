import { reportedModel } from "./model-identity"
import { createHash } from "node:crypto"
import { literalMention } from "./entity-visibility"
import type { QuestionCard } from "../questions/question-cards"
export interface RepeatPlan {
  version: "repeat-plan-v1"
  hash: string
  passportHash: string
  questions: {query:string;names:string[];entityId:string;audienceId:string;intent:string}[]
  platforms: string[]
  trials: number
  intervalHours: number
  anchorAt: string
}
export function createRepeatPlan(cards: QuestionCard[], platforms: string[], passportHash: string, anchorAt: string, trials = 3, intervalHours = 24): RepeatPlan {
  if (!Number.isInteger(trials) || trials < 2 || trials > 5) throw new Error("Repeat trials must be between 2 and 5")
  if (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 168) throw new Error("Invalid repeat interval")
  if (!Number.isFinite(Date.parse(anchorAt)) || !passportHash || !platforms.length) throw new Error("Invalid panel contract")
  const questions=cards.filter(c=>c.decision==="accept"&&c.mentionRule.metric!=="recognition").map(c=>({query:c.query,names:[...c.mentionRule.names],entityId:c.entityId,audienceId:c.audienceId,intent:c.intent}))
  if (!questions.length || new Set(questions.map(q=>q.query)).size!==questions.length || questions.some(q=>!q.names.length)) throw new Error("Invalid approved discovery panel")
  const contract={version:"repeat-plan-v1" as const,passportHash,questions,platforms:[...new Set(platforms)].sort(),trials,intervalHours,anchorAt}
  return {...contract,hash:createHash("sha256").update(JSON.stringify(contract)).digest("hex")}
}
export interface RepeatObservation {runKey?:string;platform:string;query:string;trial:number;status:string;response:string|null;observedAt:Date|null;sourceEvidence:unknown}
export function repeatSummary(plan: RepeatPlan, observations: RepeatObservation[]) {
  const platforms=plan.platforms.map(platform=>{
    let valid=0
    const waves=Array.from({length:plan.trials},(_,trial)=>{
      let mentions=0,answers=0,unknownModels=0
      const models=new Set<string>()
      for(const q of plan.questions){
        const rows=observations.filter(r=>r.platform===platform&&r.query===q.query&&r.trial===trial&&(r.runKey??"audit")==="audit"&&r.status==="COMPLETED")
        if(rows.length!==1||!rows[0].response?.trim())continue
        const row=rows[0],meta=(row.sourceEvidence as {responseMetadata?:{truncated?:boolean;completionStatus?:string}}|null)?.responseMetadata
        // Multi-trial summary requires known complete responses, unlike a legacy score.
        if(meta?.truncated!==false||meta.completionStatus&&!["normal","refusal"].includes(meta.completionStatus)||!row.observedAt)continue
        const due=Date.parse(plan.anchorAt)+trial*plan.intervalHours*3600000
        if(trial>0&&row.observedAt.getTime()<due)continue
        const model=reportedModel(row.sourceEvidence)
        if(model)models.add(model);else unknownModels++
        answers++;if(q.names.some(n=>literalMention(row.response!,n)>=0))mentions++
      }
      valid+=answers
      return {trial,answers,expected:plan.questions.length,mentions,models:[...models].sort(),unknownModels,rate:answers===plan.questions.length?100*mentions/answers:null}
    })
    const identityBlocked=waves.some(w=>w.unknownModels>0||w.models.length>1)||new Set(waves.flatMap(w=>w.models)).size>1
    const modelComparable=!identityBlocked&&waves.every(w=>w.models.length===1)
    const complete=valid===plan.questions.length*plan.trials&&modelComparable
    const rates=waves.flatMap(w=>w.rate===null?[]:[w.rate])
    return {platform,modelComparable,identityBlocked,planned:plan.questions.length*plan.trials,valid,coverage:valid/(plan.questions.length*plan.trials),waves,
      meanRate:complete?rates.reduce((s,n)=>s+n,0)/rates.length:null,
      minRate:complete?Math.min(...rates):null,maxRate:complete?Math.max(...rates):null}
  })
  return {version:"repeat-summary-v2" as const,planHash:plan.hash,platforms,
    complete:platforms.every(p=>p.meanRate!==null),
    limitation:"Описательный разброс повторов фиксированной панели; не доверительный интервал и не причинный эффект."}
}
export function repeatNotes(snapshot: unknown): string[] {
  const s=(snapshot as {repeatSummary?:ReturnType<typeof repeatSummary>}|null)?.repeatSummary
  if((s as {version?:string}|undefined)?.version==="repeat-summary-v1")return["Историческая сводка повторов не проверяет идентичность модели. Среднее и диапазон не используются для сопоставимой динамики; нужен новый baseline."]
  if(s?.version!=="repeat-summary-v2")return[]
  return [s.limitation,...s.platforms.map(p=>`${p.platform}: повторы ${p.valid}/${p.planned}; модель ${p.modelComparable?"одинаковый reported ID":p.identityBlocked?"неизвестна, смешана или изменилась — агрегирование запрещено":"ещё не подтверждена во всех волнах"}; средняя частота ${p.meanRate===null?"N/A":`${Math.round(p.meanRate)}%`}; диапазон полных волн ${p.minRate===null?"N/A":`${Math.round(p.minRate)}–${Math.round(p.maxRate!)}%`}. Исходный балл первой пробы показан отдельно.`)]
}
