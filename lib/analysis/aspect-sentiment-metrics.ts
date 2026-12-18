import {createHash} from "node:crypto"
import {z} from "zod"
import {extractAspectSentiment,ASPECT_SENTIMENT_VERSION} from "./aspect-sentiment"
import {currentAnswerEligibility,type CurrentAnswerRow} from "./current-answer-evidence"
import {assertReviewableMap,mapHash,validateBusinessMap} from "../questions/business-map"
import {assertCardsApproved,type QuestionCard} from "../questions/question-cards"
import {isQuestionSetApproved,type QuestionReview} from "../questions/review"

const hash=(value:string)=>createHash("sha256").update(value).digest("hex")
const aspects=["delivery","support","price","reliability"] as const
type Row=CurrentAnswerRow
type Job={id:string;status?:string;analysisSnapshot:unknown;generatedQueries:unknown;selectedPlatforms:string[];competitors?:string[];queryResults:Row[]}
export const aspectSentimentEnabled=()=>process.env.ASPECT_SENTIMENT_ENABLED==="true"
export function aspectSentimentMetrics(job:Job){
 const unavailable=(reason:string)=>({version:"aspect-sentiment-metrics-v1" as const,rulesVersion:ASPECT_SENTIMENT_VERSION,state:"unavailable" as const,admission:"experimental-not-independently-validated" as const,scopeHash:null,publicMetric:null,groups:[],entries:[],notes:[reason]})
 try{
  if(job.status&&job.status!=="COMPLETED")return unavailable("Разбор доступен после завершения аудита.")
  const s=job.analysisSnapshot as {businessMap?:unknown;businessMapReview?:{state?:string;hash?:string};questionCards?:QuestionCard[];questionReview?:QuestionReview;answerProvenance?:Record<string,unknown>}|null
  const map=validateBusinessMap(s?.businessMap);assertReviewableMap(map)
  if(s?.businessMapReview?.state!=="approved"||s.businessMapReview.hash!==mapHash(map))return unavailable("Нужна актуальная утверждённая карта бизнеса.")
  const queries=z.array(z.string().min(1).max(1000)).min(1).max(200).parse(job.generatedQueries)
  const platforms=z.array(z.string().min(1)).min(1).max(20).parse(job.selectedPlatforms)
  if(job.queryResults.length>4000||!isQuestionSetApproved(queries,s.questionReview)||!s.questionCards)return unavailable("Нужна утверждённая ограниченная панель вопросов.")
  if(new Set(queries).size!==queries.length||new Set(platforms).size!==platforms.length||new Set(job.queryResults.map(row=>row.id)).size!==job.queryResults.length)return unavailable("Повторяющиеся идентификаторы или панель")
  assertCardsApproved(s.questionCards,queries,map)
  const cards=s.questionCards.filter(card=>card.mentionRule.metric!=="recognition")
  const selected=[...new Set(platforms)].sort()
  const scopeHash=hash(JSON.stringify({version:ASPECT_SENTIMENT_VERSION,map:mapHash(map),cards,platforms:selected,competitors:job.competitors??[]}))
  const entries=selected.flatMap(platform=>cards.map(card=>{
   const base={platform,query:card.query,entityId:card.entityId,audienceId:card.audienceId,metric:card.mentionRule.metric,names:card.mentionRule.names}
   const missing=(reason:string)=>({...base,answerId:null as string|null,responseHash:null as string|null,state:"unavailable" as const,reason,diagnostic:null as ReturnType<typeof extractAspectSentiment>|null})
   const matches=job.queryResults.filter(row=>row.platform===platform&&row.query===card.query)
   if(matches.length!==1)return missing(matches.length?"Неоднозначные ответы":"Ответ отсутствует")
   const row=matches[0],digest=hash(row.response)
   if(!currentAnswerEligibility(job.id,row,s).usable)return missing("Provenance или пригодность ответа не подтверждены")
   const others=map.entities.filter(entity=>entity.id!==card.entityId).flatMap(entity=>[entity.name,...entity.aliases??[]]).concat(job.competitors??[])
   if(card.mentionRule.names.some(name=>others.some(other=>other.toLowerCase()===name.toLowerCase())))return missing("Имя цели неоднозначно между сущностями")
   const diagnostic=extractAspectSentiment(row.response,card.mentionRule.names,others)
   return{...base,answerId:row.id,responseHash:digest,state:diagnostic.targetAbsent?"target-absent" as const:"diagnostic" as const,reason:null,diagnostic}
  }))
  const keys=[...new Set(entries.map(row=>JSON.stringify([row.platform,row.entityId,row.audienceId,row.metric])))]
  const groups=keys.map(key=>{const rows=entries.filter(row=>JSON.stringify([row.platform,row.entityId,row.audienceId,row.metric])===key),first=rows[0],eligible=rows.filter(row=>row.diagnostic)
   return{platform:first.platform,entityId:first.entityId,audienceId:first.audienceId,metric:first.metric,planned:rows.length,eligible:eligible.length,unavailable:rows.length-eligible.length,targetAbsent:eligible.filter(row=>row.diagnostic!.targetAbsent).length,unknownContext:eligible.filter(row=>row.diagnostic!.unknown>0).length,aspects:aspects.map(aspect=>{const values=eligible.map(row=>row.diagnostic!.aspects.find(value=>value.aspect===aspect)!);return{aspect,assessedAnswers:values.filter(value=>value.state!=="not_measured").length,positiveSpans:values.reduce((sum,value)=>sum+value.positive,0),negativeSpans:values.reduce((sum,value)=>sum+value.negative,0),conflictingAnswers:values.filter(value=>value.state==="conflicting").length,value:null}})}
  })
  return{version:"aspect-sentiment-metrics-v1" as const,rulesVersion:ASPECT_SENTIMENT_VERSION,state:entries.some(row=>row.state==="unavailable")?"partial" as const:"diagnostic" as const,admission:"experimental-not-independently-validated" as const,scopeHash,publicMetric:null,groups,entries,notes:["Экспериментальный разбор явных оценок только в утверждённой discovery-панели. Числа отражают фрагменты текста, не качество бизнеса или независимую оценку точности.","Отсутствие цели, неподдержанный контекст и недоступный ответ различаются. Конфликтующие оценки не усредняются. Публичный sentiment score не допущен."]}
 }catch{return unavailable("Карта, панель или контракт ответов не прошли проверку.")}
}
export type AspectSentimentMetrics=ReturnType<typeof aspectSentimentMetrics>
