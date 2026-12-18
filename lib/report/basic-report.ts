import {reviewOf} from "./final-review"
import { entitySoVNotes } from "../analysis/entity-share-of-voice"
import { citationMetricNotes } from "../analysis/citation-metrics"
import { recommendationReadContext } from "./recommendation-context"
import { recommendationNotes } from "../analysis/recommendation-metrics"
import { panelCoverageNotes } from "../analysis/panel-coverage"
import { buildGeoReportPayload, geoPayloadNotes } from "./geo-payload"
import type { GeoReportPayload } from "./geo-payload-types"
import { measurementNotes } from "../analysis/measurement-passport"
import {buildBasicAnalysis,type BasicAnswer} from "./basic-analysis"
import {literalMention} from "../analysis/entity-visibility"
import {isBrandQuestion} from "../analysis/query-methodology"
import {isCompetitorCategory} from "../analysis/competitor-names"
import type {QuestionCard} from "../questions/question-cards"
export function basicAnalysisForJob(job:{id?:string;status?:string;competitors?:string[];tier:string;companyName:string;queryResults:BasicAnswer[];analysisSnapshot:unknown;report:{competitorMatrix:unknown}|null;selectedPlatforms?:string[];generatedQueries?:unknown;factualReport?:{metrics:unknown;notes:string[]}},payload?:GeoReportPayload){
 if(!["BASIC","MONITOR_START"].includes(job.tier))return undefined
 const snapshot=job.analysisSnapshot as {questionCards?:QuestionCard[];entityMeasurementVersion?:string}|null
 const cards=snapshot?.questionCards??[]
 const p=payload??buildGeoReportPayload(job)
 if(p.state!=="measured")return undefined
 const rows=job.queryResults.filter(r=>p.discovery.answerIds.includes(r.id)).filter(r=>!isBrandQuestion(r.query)).flatMap(r=>{
  if(!snapshot?.entityMeasurementVersion)return[r]
  const card=cards.find(c=>c.query===r.query&&c.decision==="accept"&&c.mentionRule.metric!=="recognition")
  return card?[{...r,brandMentioned:card.mentionRule.names.some(n=>literalMention(r.response,n)>=0)}]:[]
 })
 const alternatives=Array.isArray(job.report?.competitorMatrix)?job.report.competitorMatrix.flatMap(c=>c&&typeof c==="object"&&"name"in c&&typeof c.name==="string"&&!isCompetitorCategory(c.name)?[c.name]:[]):[]
 const aliases=[...new Set(cards.filter(c=>c.decision==="accept"&&c.mentionRule.metric!=="recognition").flatMap(c=>c.mentionRule.names))]
 const answerNames=Object.fromEntries(rows.flatMap(r=>{const c=cards.find(c=>c.query===r.query&&c.decision==="accept"&&c.mentionRule.metric!=="recognition");return c?[[r.id,c.mentionRule.names]]:[]}))
 rows.sort((a,b)=>a.query.localeCompare(b.query,"ru")||a.platform.localeCompare(b.platform))
 const analysis=buildBasicAnalysis(job.companyName,rows,alternatives,aliases,answerNames)
 analysis.actions=p.addressedRecommendations.state==="observed"?p.addressedRecommendations.recommendations.map(item=>({
  url:item.url,observedAt:item.observedAt,findingId:item.findingId,expectedGeoMetric:item.expectedGeoMetric,effect:"hypothesis",
  title:`Проверка ${item.findingId}: ${item.url}`,
  observation:`${item.observedAt}; URL ${item.url}. ${item.evidence}`,
  task:`${item.action} ${item.limitation}`,
  check:`${item.verification.expected} Сопоставимый GEO-повтор: ${item.expectedGeoMetric}.`,query:"",
 })):[]
 if(job.tier==="MONITOR_START")analysis.limitations=analysis.limitations.filter(line=>!line.startsWith("BASIC:"))
 if(!analysis.actions.length)analysis.limitations.push("Дефекты конкретных страниц не подтверждены. Низкая доля упоминаний не устанавливает дефект страницы.")
 if(p.state==="measured"){analysis.rate=p.discovery.mention.value!;analysis.mentions=p.discovery.mention.numerator;analysis.answerCount=p.discovery.mention.denominator}
 const review=reviewOf(job.analysisSnapshot)
 if(review){
  analysis.conclusion=review.summary
  analysis.sources=review.sources
  analysis.actions.forEach((action,i)=>{if(review.actions[i])action.task=review.actions[i]})
 }
 analysis.examples=analysis.platforms.flatMap(p=>{
  const row=rows.find(r=>r.platform===p.platform&&!r.brandMentioned)
  return row?[{query:row.query,response:row.response.slice(0,200),platform:p.platform}]:[]
 })
 analysis.limitations.push(...geoPayloadNotes(p),...measurementNotes(job.analysisSnapshot,{entitySoV:entitySoVNotes({entitySoV:p.evidence.entitySoV,comparisonSelection:(job.analysisSnapshot as {comparisonSelection?:string}|null)?.comparisonSelection}),citations:citationMetricNotes({citationMetrics:p.evidence.citation}),recommendation:recommendationNotes(job.analysisSnapshot,recommendationReadContext(job)),facts:job.factualReport?.notes,questionCoverage:panelCoverageNotes(job.analysisSnapshot,job.generatedQueries)}))
 return analysis
}
