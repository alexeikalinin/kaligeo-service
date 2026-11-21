import { panelCoverageNotes } from "../analysis/panel-coverage"
import { buildGeoReportPayload, geoPayloadNotes } from "./geo-payload"
import type { GeoReportPayload } from "./geo-payload-types"
import { measurementNotes } from "../analysis/measurement-passport"
import {buildBasicAnalysis,type BasicAnswer} from "./basic-analysis"
import {literalMention} from "../analysis/entity-visibility"
import {isBrandQuestion} from "../analysis/query-methodology"
import {isCompetitorCategory} from "../analysis/competitor-names"
import type {QuestionCard} from "../questions/question-cards"
export function basicAnalysisForJob(job:{tier:string;companyName:string;queryResults:BasicAnswer[];analysisSnapshot:unknown;report:{competitorMatrix:unknown}|null;selectedPlatforms?:string[];generatedQueries?:unknown;factualReport?:{metrics:unknown;notes:string[]}},payload?:GeoReportPayload){
 if(!["BASIC","MONITOR_START"].includes(job.tier))return undefined
 const snapshot=job.analysisSnapshot as {questionCards?:QuestionCard[];entityMeasurementVersion?:string}|null
 const cards=snapshot?.questionCards??[]
 const p=payload??buildGeoReportPayload(job)
 const rows=job.queryResults.filter(r=>p.state==="historical"||p.discovery.answerIds.includes(r.id)).filter(r=>!isBrandQuestion(r.query)).flatMap(r=>{
  if(!snapshot?.entityMeasurementVersion)return[r]
  const card=cards.find(c=>c.query===r.query&&c.decision==="accept"&&c.mentionRule.metric!=="recognition")
  return card?[{...r,brandMentioned:card.mentionRule.names.some(n=>literalMention(r.response,n)>=0)}]:[]
 })
 const alternatives=Array.isArray(job.report?.competitorMatrix)?job.report.competitorMatrix.flatMap(c=>c&&typeof c==="object"&&"name"in c&&typeof c.name==="string"&&!isCompetitorCategory(c.name)?[c.name]:[]):[]
 const aliases=[...new Set(cards.filter(c=>c.decision==="accept"&&c.mentionRule.metric!=="recognition").flatMap(c=>c.mentionRule.names))]
 const answerNames=Object.fromEntries(rows.flatMap(r=>{const c=cards.find(c=>c.query===r.query&&c.decision==="accept"&&c.mentionRule.metric!=="recognition");return c?[[r.id,c.mentionRule.names]]:[]}))
 const analysis=buildBasicAnalysis(job.companyName,rows,alternatives,aliases,answerNames)
 if(p.state==="measured"){analysis.rate=p.discovery.mention.value!;analysis.mentions=p.discovery.mention.numerator;analysis.answerCount=p.discovery.mention.denominator}
 analysis.limitations.push(...geoPayloadNotes(p),...measurementNotes(job.analysisSnapshot,{facts:job.factualReport?.notes,questionCoverage:panelCoverageNotes(job.analysisSnapshot,job.generatedQueries)}))
 return analysis
}
