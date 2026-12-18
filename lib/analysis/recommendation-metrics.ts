import { createHash } from "node:crypto"
import type { QuestionCard } from "../questions/question-cards"
import { classifyRecommendation, RECOMMENDATION_VERSION } from "./recommendation-evidence"
import { trustedRecommendationAdmission,trustedRecommendationApplicability,recommendationArtifactHash } from "../quality/recommendation-admission"
type RecommendationRow={id:string;platform:string;query:string;response:string}
type RecommendationQuality={platform:string;query:string;usable:boolean}
export interface RecommendationReadContext {rows:RecommendationRow[];cards:QuestionCard[];platforms:string[];quality:RecommendationQuality[];applicability?:{jobId:string;businessMapHash:string}}
export function recommendationAnswerSetHash(rows:RecommendationRow[],quality:RecommendationQuality[]){return recommendationArtifactHash({rows:rows.map(({id,platform,query,response})=>({id,platform,query,response})).sort((a,b)=>a.id.localeCompare(b.id)||a.platform.localeCompare(b.platform)||a.query.localeCompare(b.query)||a.response.localeCompare(b.response)),quality:quality.map(({platform,query,usable})=>({platform,query,usable})).sort((a,b)=>a.platform.localeCompare(b.platform)||a.query.localeCompare(b.query)||Number(a.usable)-Number(b.usable))})}
export function calculateRecommendationMetrics(rows:RecommendationRow[],cards:QuestionCard[],platforms:string[],quality?:RecommendationQuality[],applicability?:RecommendationReadContext["applicability"]) {
  const panel=cards.filter(c=>c.decision==="accept"&&c.mentionRule.metric!=="recognition"&&c.measurementIntent==="recommendation")
  const panelHash=createHash("sha256").update(JSON.stringify({panel,platforms:[...new Set(platforms)].sort()})).digest("hex")
  const scope=applicability&&quality?trustedRecommendationApplicability({...applicability,panelHash,answerSetHash:recommendationAnswerSetHash(rows,quality)}):null
  const admission=trustedRecommendationAdmission(scope??undefined)
  return {version:RECOMMENDATION_VERSION,panelHash,validation:admission.status==="admitted"?"admitted" as const:"experimental" as const,admission,panelQuestions:panel.length,
    platforms:[...new Set(platforms)].sort().map(platform=>{
      const evidence=panel.map(c=>{
        const matches=rows.filter(r=>r.platform===platform&&r.query===c.query)
        const eligibility=quality?.filter(q=>q.platform===platform&&q.query===c.query)
        return {query:c.query,answerId:matches.length===1?matches[0].id:null,
          classification:matches.length===1&&matches[0].response.trim()&&(!quality||eligibility?.length===1&&eligibility[0].usable===true)?classifyRecommendation(matches[0].response,c.mentionRule.names):null}
      })
      const valid=evidence.filter(e=>e.classification),unknown=evidence.filter(e=>!e.classification||e.classification.label==="unknown").length
      const recommended=evidence.filter(e=>e.classification?.label==="recommended").length
      const rankable=evidence.filter(e=>e.classification?.rank!==null&&e.classification?.rank!==undefined).length
      const top=(n:number)=>evidence.filter(e=>e.classification?.label==="recommended"&&e.classification.rank!==null&&e.classification.rank<=n).length
      const complete=panel.length>0&&valid.length===panel.length&&unknown===0
      return {platform,planned:panel.length,answered:valid.length,unknown,recommended,rankable,top1:top(1),top3:top(3),
        recommendationRate:complete?100*recommended/panel.length:null,
        top1Rate:complete&&rankable===panel.length?100*top(1)/panel.length:null,
        top3Rate:complete&&rankable===panel.length?100*top(3)/panel.length:null,evidence}
    })}
}
/** Saved admission flags/numbers are never authority. Recompute from the current verified panel.
 * Caller supplies already approved question cards and actual response eligibility; absent context is N/A.
 */
export function readRecommendationMetrics(saved:unknown,current?:RecommendationReadContext){
 if(!current||!Array.isArray(current.quality)||!saved||typeof saved!=="object"||!("version"in saved)||saved.version!==RECOMMENDATION_VERSION||!("panelHash"in saved))return null
 try{const fresh=calculateRecommendationMetrics(current.rows,current.cards,current.platforms,current.quality,current.applicability);return saved.panelHash===fresh.panelHash?fresh:null}catch{return null}
}
export function recommendationNotes(snapshot:unknown,current?:RecommendationReadContext):string[]{
  const saved=(snapshot as {recommendationMetrics?:unknown}|null)?.recommendationMetrics
  if(!saved||typeof saved!=="object"||!("version"in saved)||saved.version!==RECOMMENDATION_VERSION)return[]
  const m=readRecommendationMetrics(saved,current)
  if(!m)return["Экспериментальная разметка рекомендаций: независимая ручная оценка качества ещё не пройдена. На общий балл и алерты не влияет.","Рекомендации и позиции: N/A — текущие ответы/пригодность/панель не проверены или сохранённая область изменилась."]
  if(!m.panelQuestions)return["Рекомендации и позиции: N/A — вопросы ещё не размечены и не утверждены как рекомендательная панель."]
  // Independently re-read code-owned authority. A forged snapshot validation label cannot admit anything.
  const admission=trustedRecommendationAdmission(m.admission?.scope)
  const admitted=admission.status==="admitted"&&m.admission?.artifactHash===admission.artifactHash&&m.validation==="admitted"
  return [admitted?`Правила рекомендаций допущены для области ${admission.scope!.language}/${admission.scope!.businessProfile}; протокол ${admission.protocolHash}, артефакт ${admission.artifactHash}. Это не гарантия точности отдельного ответа; общий mention score не заменяется.`:"Экспериментальная разметка рекомендаций: независимая ручная оценка качества ещё не пройдена. На общий балл и алерты не влияет.",
    ...m.platforms.map(p=>`${p.platform}: явные рекомендации ${p.recommended}/${p.planned}; неизвестные ${p.unknown}; интерпретируемый ранг ${p.rankable}/${p.planned}. Диагностическая доля рекомендаций ${p.recommendationRate===null?"N/A":`${Math.round(p.recommendationRate)}%`}; топ-3 ${p.top3Rate===null?"N/A":`${Math.round(p.top3Rate)}%`}.`)]
}
