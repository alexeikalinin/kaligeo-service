import { currentAnswerObservations } from "@/lib/analysis/current-observations"
import { summarizeModelIdentity } from "@/lib/analysis/model-identity"
import {expect,it,afterEach,vi} from 'vitest'
import {localAspectReportFixture} from '@/scripts/quality/local-report-fixture.mjs'
import {buildSourceEvidence} from '@/lib/analysis/source-evidence'
import {currentCitationMetrics} from '@/lib/report/citation-context'
import {reportDelivery} from '@/lib/report/report-delivery'
import {basicAnalysisForJob} from '@/lib/report/basic-report'
import type {SourceEvidence} from '@/lib/analysis/source-evidence'

afterEach(()=>vi.unstubAllEnvs())
function fixture(){
 // Synthetic native evidence only; no provider or human validation is claimed.
 const f=localAspectReportFixture()
 const snapshot=f.snapshot as typeof f.snapshot&{answerProvenance:Record<string,{sourceEvidence:SourceEvidence}>,citationMetrics:unknown}
 for(const row of f.rows){
  const metadata=snapshot.answerProvenance[row.id].sourceEvidence.responseMetadata
  snapshot.answerProvenance[row.id].sourceEvidence={...buildSourceEvidence(row.response,row.response.includes(f.name)?['https://www.qa-synthetic.example.test/page']:[],true),responseMetadata:metadata}
 }
 snapshot.citationMetrics={version:'citation-metrics-v1',platforms:[{platform:'CHATGPT',ownedCitationRate:999,privateMarker:'FORGED_CITATION_SUMMARY'}]}
 return {id:f.id,status:'COMPLETED',tier:'BASIC',companyName:f.name,websiteUrl:'https://qa-synthetic.example.test',selectedPlatforms:f.platforms,generatedQueries:f.queries,analysisSnapshot:snapshot,queryResults:f.rows.map(row=>({...row,brandMentioned:false})),report:{competitorMatrix:[]}}
}
it('publishes native citation counts from current default provenance with the attempt journal off',()=>{
 vi.stubEnv('MEASUREMENT_JOURNAL_ENABLED','false')
 const job=fixture(),metrics=currentCitationMetrics(job)!
 expect(metrics.platforms).toHaveLength(2)
 for(const platform of metrics.platforms)expect(platform).toMatchObject({planned:2,eligible:2,ownedAnswers:1,ownedCitationRate:50,unknown:0})
 const identities=summarizeModelIdentity(job.selectedPlatforms,job.generatedQueries,'QA-SYNTHETIC-passport',currentAnswerObservations(job.id,job.queryResults,job.selectedPlatforms,job.generatedQueries,job.analysisSnapshot))
 expect(identities.platforms.every(platform=>platform.state==='reported'&&platform.reported===3&&platform.missing===0)).toBe(true)
 const delivery=reportDelivery(job),basic=basicAnalysisForJob(job,delivery.payload)!
 expect(delivery.payload.evidence.citation).toEqual(metrics)
 expect(JSON.stringify(delivery.payload)).not.toContain('FORGED_CITATION_SUMMARY')
 const notes=delivery.notes.filter(note=>note.includes('цитирование собственного сайта 50%'))
 expect(notes).toHaveLength(2);expect(basic.limitations).toEqual(expect.arrayContaining(notes))
})
it('invalidates stale answer bytes and preserves unknown instead of reusing saved citation percentages',()=>{
 const job=fixture(),before=reportDelivery(job)
 job.queryResults[0].response+=' QA-SYNTHETIC changed after capture'
 const after=reportDelivery(job),metrics=currentCitationMetrics(job)!
 expect(after.payload.fingerprint).not.toBe(before.payload.fingerprint)
 expect(metrics.platforms.find(row=>row.platform==='CHATGPT')).toMatchObject({planned:2,eligible:1,unknown:1,ownedCitationRate:null,citationShare:null})
 expect(metrics.platforms.find(row=>row.platform==='GEMINI')?.ownedCitationRate).toBe(50)
 expect(after.notes.join(' ')).toContain('цитирование собственного сайта N/A')
})
it('rejects unapproved scope, ambiguous answer pairs and absent legacy provenance',()=>{
 const job=fixture()
 expect(currentCitationMetrics({...job,analysisSnapshot:{...job.analysisSnapshot,businessMapReview:{state:'pending'}}})).toBeNull()
 const missing=currentCitationMetrics({...job,analysisSnapshot:{...job.analysisSnapshot,answerProvenance:{}}})!
 expect(missing.platforms.every(row=>row.unknown===2&&row.ownedCitationRate===null)).toBe(true)
 job.queryResults.push({...job.queryResults[0],id:'QA-SYNTHETIC-duplicate-pair'})
 expect(currentCitationMetrics(job)?.platforms.find(row=>row.platform==='CHATGPT')).toMatchObject({unknown:1,ownedCitationRate:null})
})

it('keeps malformed stored native links unavailable instead of throwing or counting them as empty citations',()=>{
 const job=fixture(),evidence=job.analysisSnapshot.answerProvenance[job.queryResults[0].id].sourceEvidence
 Object.assign(evidence,{links:[null]})
 expect(()=>reportDelivery(job)).not.toThrow()
 expect(currentCitationMetrics(job)?.platforms.find(row=>row.platform==='CHATGPT')).toMatchObject({unknown:1,ownedCitationRate:null})
 Object.assign(evidence,{links:[{url:'not-a-url',origin:'provider_citation'}]})
 expect(currentCitationMetrics(job)?.platforms.find(row=>row.platform==='CHATGPT')?.ownedCitationRate).toBeNull()
})
