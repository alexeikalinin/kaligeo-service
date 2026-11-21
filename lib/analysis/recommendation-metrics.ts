import { createHash } from "node:crypto"
import type { QuestionCard } from "../questions/question-cards"
import { classifyRecommendation, RECOMMENDATION_VERSION } from "./recommendation-evidence"
export function calculateRecommendationMetrics(rows:{id:string;platform:string;query:string;response:string}[],cards:QuestionCard[],platforms:string[],quality?:{platform:string;query:string;usable:boolean}[]) {
  const panel=cards.filter(c=>c.decision==="accept"&&c.mentionRule.metric!=="recognition"&&c.measurementIntent==="recommendation")
  return {version:RECOMMENDATION_VERSION,panelHash:createHash("sha256").update(JSON.stringify({panel,platforms:[...new Set(platforms)].sort()})).digest("hex"),validation:"experimental" as const,panelQuestions:panel.length,
    platforms:[...new Set(platforms)].sort().map(platform=>{
      const evidence=panel.map(c=>{
        const matches=rows.filter(r=>r.platform===platform&&r.query===c.query)
        return {query:c.query,answerId:matches.length===1?matches[0].id:null,
          classification:matches.length===1&&matches[0].response.trim()&&(!quality||quality.some(q=>q.platform===platform&&q.query===c.query&&q.usable))?classifyRecommendation(matches[0].response,c.mentionRule.names):null}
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
export function recommendationNotes(snapshot:unknown):string[]{
  const m=(snapshot as {recommendationMetrics?:ReturnType<typeof calculateRecommendationMetrics>}|null)?.recommendationMetrics
  if(m?.version!==RECOMMENDATION_VERSION)return[]
  if(!m.panelQuestions)return["Рекомендации и позиции: N/A — вопросы ещё не размечены и не утверждены как рекомендательная панель."]
  return ["Экспериментальная разметка рекомендаций: независимая ручная оценка качества ещё не пройдена. На общий балл и алерты не влияет.",
    ...m.platforms.map(p=>`${p.platform}: явные рекомендации ${p.recommended}/${p.planned}; неизвестные ${p.unknown}; интерпретируемый ранг ${p.rankable}/${p.planned}. Диагностическая доля рекомендаций ${p.recommendationRate===null?"N/A":`${Math.round(p.recommendationRate)}%`}; топ-3 ${p.top3Rate===null?"N/A":`${Math.round(p.top3Rate)}%`}.`)]
}
