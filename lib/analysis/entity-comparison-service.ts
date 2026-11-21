import { mapHash, type BusinessMap } from "../questions/business-map"
import { isQuestionSetApproved, type QuestionReview } from "../questions/review"
import { assertCardsApproved } from "../questions/question-cards"
import { prisma } from "../prisma"
import { createMeasurementPassport, readMeasurementPassport } from "./measurement-passport"
import { createEntityComparisonPanel, calculateEntitySoV, type ComparisonGroupInput, type EntityComparisonPanel } from "./entity-share-of-voice"
import type { QuestionCard } from "../questions/question-cards"
/** Operator-approved set. Completed audits may be reanalysed, labeled retrospective. */
export async function prepareEntityComparison(jobId:string,groups:ComparisonGroupInput[]){
 const job=await prisma.auditJob.findUniqueOrThrow({where:{id:jobId},include:{queryResults:true}})
 const s=job.analysisSnapshot as {questionCards?:QuestionCard[];questionReview?:QuestionReview;businessMap?:BusinessMap;businessMapReview?:{state:string;hash:string};entityComparisonPanel?:EntityComparisonPanel;comparisonSelection?:string}|null
 const passport=readMeasurementPassport(job.analysisSnapshot)
 if(!passport||!s?.questionCards||!Array.isArray(job.generatedQueries)||!isQuestionSetApproved(job.generatedQueries as string[],s.questionReview)||!s.businessMap||s.businessMapReview?.state!=="approved"||s.businessMapReview.hash!==mapHash(s.businessMap))throw new Error("Comparison requires approved business map, questions and passport")
 if(passport.hash!==createMeasurementPassport(job.selectedPlatforms,job.generatedQueries as string[]).hash)throw new Error("Measurement configuration changed")
 assertCardsApproved(s.questionCards,job.generatedQueries as string[],s.businessMap!)
 const panel=createEntityComparisonPanel(s.questionCards,job.selectedPlatforms,passport.hash,groups)
 if(s.entityComparisonPanel&&s.entityComparisonPanel.hash!==panel.hash)throw new Error("Comparison set is immutable; create a new baseline")
 const entitySoV=calculateEntitySoV(panel,job.queryResults)
 // Atomic JSON merge avoids replacing other analysis stages with an old snapshot.
 await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=COALESCE("analysisSnapshot",'{}'::jsonb)||${JSON.stringify({entityComparisonPanel:panel,entitySoV,comparisonSelection:s.comparisonSelection??(!job.queryResults.length&&["PENDING","GENERATING_QUERIES"].includes(job.status)?"prospective":"retrospective")})}::jsonb WHERE id=${jobId} AND ("analysisSnapshot"->'entityComparisonPanel' IS NULL OR "analysisSnapshot"->'entityComparisonPanel'->>'hash'=${panel.hash})`
 const saved=await prisma.auditJob.findUniqueOrThrow({where:{id:jobId},select:{analysisSnapshot:true}})
 if((saved.analysisSnapshot as {entityComparisonPanel?:EntityComparisonPanel;comparisonSelection?:string}|null)?.entityComparisonPanel?.hash!==panel.hash)throw new Error("Concurrent comparison configuration conflict")
 return {panel,entitySoV}
}
