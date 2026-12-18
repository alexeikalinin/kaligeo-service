import {expect,it} from 'vitest'
import {localAspectReportFixture} from '@/scripts/quality/local-report-fixture.mjs'
import {basicAnalysisForJob} from '@/lib/report/basic-report'
import {reportDelivery} from '@/lib/report/report-delivery'
import {recommendationReadContext} from '@/lib/report/recommendation-context'
import {calculateRecommendationMetrics,recommendationNotes} from '@/lib/analysis/recommendation-metrics'
import type {QuestionCard} from '@/lib/questions/question-cards'

it('keeps BASIC recommendation notes bound to the same current answers as other exports',()=>{
 // Explicit QA contracts only; this fixture grants no real human admission.
 const fixture=localAspectReportFixture()
 const snapshot={...fixture.snapshot,questionCards:fixture.snapshot.questionCards.map((card:QuestionCard)=>({...card,measurementIntent:card.mentionRule.metric==='recognition'?'information' as const:'recommendation' as const}))}
 const job={id:fixture.id,status:'COMPLETED',tier:'BASIC',companyName:fixture.name,selectedPlatforms:fixture.platforms,generatedQueries:fixture.queries,queryResults:fixture.rows.map(row=>({...row,brandMentioned:false})),analysisSnapshot:snapshot,report:{competitorMatrix:[]}}
 const context=recommendationReadContext(job)!
 expect(context).toBeDefined()
 Object.assign(snapshot,{recommendationMetrics:calculateRecommendationMetrics(context.rows,context.cards,context.platforms,context.quality)})
 const expected=recommendationNotes(snapshot,context),delivery=reportDelivery(job),basic=basicAnalysisForJob(job,delivery.payload)!
 expect(expected.some(note=>note.includes('CHATGPT:'))).toBe(true)
 expect(delivery.notes).toEqual(expect.arrayContaining(expected))
 expect(basic.limitations).toEqual(expect.arrayContaining(expected))
 // Changes must not resurrect the saved diagnostic counters in BASIC.
 job.queryResults[0].response+=' QA-SYNTHETIC changed after provenance'
 const changed=recommendationNotes(snapshot,recommendationReadContext(job))
 const updated=basicAnalysisForJob(job)!
 expect(updated.limitations).toEqual(expect.arrayContaining(changed))
 expect(changed.join(' ')).toContain('N/A')
})
