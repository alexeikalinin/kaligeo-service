import { z } from "zod"
import type { GeoReportInput } from "./geo-payload"
import type { RecommendationReadContext } from "../analysis/recommendation-metrics"
import { currentAnswerEligibility } from "../analysis/current-answer-evidence"
import { assertReviewableMap, mapHash, validateBusinessMap } from "../questions/business-map"
import { assertCardsApproved, type QuestionCard } from "../questions/question-cards"
import { isQuestionSetApproved, type QuestionReview } from "../questions/review"

/** Derive semantic authority from current approved inputs, never saved counters. */
export function recommendationReadContext(job:GeoReportInput):RecommendationReadContext|undefined {
 try {
  if(!job.id)return undefined
  const s=job.analysisSnapshot as {businessMap?:unknown;businessMapReview?:{state?:string;hash?:string};questionReview?:QuestionReview;questionCards?:QuestionCard[]}|null
  const map=validateBusinessMap(s?.businessMap);assertReviewableMap(map)
  const businessMapHash=mapHash(map)
  if(s?.businessMapReview?.state!=="approved"||s.businessMapReview.hash!==businessMapHash)return undefined
  const queries=z.array(z.string().min(1).max(1000)).min(1).max(200).parse(job.generatedQueries)
  const platforms=z.array(z.string().min(1)).min(1).max(20).parse(job.selectedPlatforms)
  if(new Set(queries).size!==queries.length||new Set(platforms).size!==platforms.length||!isQuestionSetApproved(queries,s.questionReview)||!s.questionCards)return undefined
  assertCardsApproved(s.questionCards,queries,map)
  const rows=(job.queryResults??[]).filter(r=>queries.includes(r.query)&&platforms.includes(r.platform))
  if(rows.length>4000||new Set(rows.map(r=>r.id)).size!==rows.length)return undefined
  const quality=platforms.flatMap(platform=>queries.map(query=>{
   const matches=rows.filter(r=>r.platform===platform&&r.query===query)
   return {platform,query,usable:matches.length===1&&currentAnswerEligibility(job.id!,matches[0],job.analysisSnapshot).usable}
  }))
  return {rows,cards:s.questionCards,platforms,quality,applicability:{jobId:job.id,businessMapHash}}
 }catch{return undefined}
}
