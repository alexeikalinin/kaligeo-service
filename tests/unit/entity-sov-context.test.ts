import {reportDelivery} from "@/lib/report/report-delivery"
import {basicAnalysisForJob} from "@/lib/report/basic-report"
import {createHash} from "node:crypto"
import {expect,it} from "vitest"
import {geoReportJob} from "../fixtures/geo-report"
import {mapHash} from "@/lib/questions/business-map"
import {questionHash} from "@/lib/questions/review"
import {responseMetadata} from "@/lib/ai-clients/response-metadata"
import {createEntityComparisonPanel} from "@/lib/analysis/entity-share-of-voice"
import {createMeasurementPassport} from "@/lib/analysis/measurement-passport"
import {currentEntitySoV} from "@/lib/report/entity-sov-context"
const hash=(text:string)=>createHash("sha256").update(text).digest("hex")
function fixture(){
 const job=geoReportJob(),createdAt=new Date("2026-11-19T00:00:00Z")
 job.generatedQueries[2]="Что известно о компании «Brand»? Укажи источники.";job.analysisSnapshot.questionCards[2].query=job.generatedQueries[2];job.queryResults.filter(row=>row.id.endsWith("2")).forEach(row=>{row.query=job.generatedQueries[2]})
 job.analysisSnapshot.measurementPassport={...createMeasurementPassport(job.selectedPlatforms,job.generatedQueries),recordedAt:createdAt.toISOString()}
 const queryResults=job.queryResults.map(row=>({...row,createdAt,response:row.id.endsWith("0")?"Brand Rival Rival Outside":row.id.endsWith("1")?"Rival":"Brand Rival"}))
 const answerProvenance=Object.fromEntries(queryResults.map(row=>[row.id,{version:"answer-measurement-v1",answerId:row.id,jobId:job.id,platform:row.platform,query:row.query,responseHash:hash(row.response),observedAt:createdAt.toISOString(),runKey:"audit",trial:0,requestContract:{panelHash:hash(JSON.stringify([row.query])),surfaces:[{platform:row.platform}]},sourceEvidence:{responseMetadata:responseMetadata({finishReason:"stop"})}}]))
 const entityComparisonPanel=createEntityComparisonPanel(job.analysisSnapshot.questionCards,job.selectedPlatforms,job.analysisSnapshot.measurementPassport.hash,[{entityId:"company",audienceId:"buyers",competitors:[{id:"rival",name:"Rival",aliases:["Competitor"]}]}])
 return {...job,queryResults,analysisSnapshot:{...job.analysisSnapshot,businessMapReview:{state:"approved",hash:mapHash(job.analysisSnapshot.businessMap)},questionReview:{state:"approved" as const,hash:questionHash(job.generatedQueries),notes:"fixture"},answerProvenance,entityComparisonPanel,entitySoV:{version:"entity-sov-v1",panelHash:entityComparisonPanel.hash,forgedScore:100,privateMarker:"SAVED_FALSE_SOV"}}}
}
it("recomputes fixed-set presence from current answers and ignores saved scores and unknown competitors",()=>{
 const job=fixture(),result=currentEntitySoV(job)!,platform=result.groups[0].platforms[0]
 expect(platform).toMatchObject({planned:2,answered:2,complete:true,denominator:3})
 expect(platform.members).toHaveLength(2)
 expect(platform.members[0]).toMatchObject({id:"target",mentions:1});expect(platform.members[0].share).toBeCloseTo(100/3)
 expect(platform.members[1]).toMatchObject({id:"rival",mentions:2})
 expect(JSON.stringify(result)).not.toContain("SAVED_FALSE_SOV");expect(JSON.stringify(platform.members)).not.toContain("Outside")
 expect(result.groups[0].platforms.every(p=>p.planned===2)).toBe(true) // recognition remains excluded
 const row=job.queryResults[0];row.response="Rival";job.analysisSnapshot.answerProvenance[row.id].responseHash=hash(row.response)
 const fresh=currentEntitySoV(job)!.groups[0].platforms[0]
 expect(fresh.denominator).toBe(2);expect(fresh.members[0].share).toBe(0)
})
it("rejects edited frozen participant names, aliases, questions, targets or hashes rather than silently rebuilding a new set",()=>{
 const mutations=[
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.entityComparisonPanel.hash="0".repeat(64)},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.entityComparisonPanel.groups[0].members[0].name="Changed"},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.entityComparisonPanel.groups[0].members[0].names=["Changed"]},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.entityComparisonPanel.groups[0].members[1].names.push("New alias")},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.entityComparisonPanel.groups[0].members[1].target=true},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.entityComparisonPanel.groups[0].queries[0]="Different"},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.entityComparisonPanel.groups[0].excludedQueries.push("Invented")},
 ]
 for(const mutate of mutations){const job=fixture();mutate(job);expect(currentEntitySoV(job)).toBeNull()}
})
it("requires current approved scope and matching saved passport panel/platforms",()=>{
 const mutations=[
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.businessMapReview.hash="stale"},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.questionReview.hash="stale"},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.measurementPassport.panelHash=hash("other")},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.measurementPassport.hash=hash("other")},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.measurementPassport.surfaces.pop()},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.measurementPassport.surfaces.push(job.analysisSnapshot.measurementPassport.surfaces[0])},
 ]
 for(const mutate of mutations){const job=fixture();mutate(job);expect(currentEntitySoV(job)).toBeNull()}
 const job=fixture();expect(currentEntitySoV({...job,analysisSnapshot:{...job.analysisSnapshot,entityComparisonPanel:null}})).toBeNull()
})
it("does not count missing, duplicate, stale or incomplete responses as usable comparison answers",()=>{
 const mutations=[
  (job:ReturnType<typeof fixture>)=>{job.queryResults.splice(0,1)},
  (job:ReturnType<typeof fixture>)=>{job.queryResults.push({...job.queryResults[0],id:"duplicate-pair"})},
  (job:ReturnType<typeof fixture>)=>{job.queryResults[0].response+=" mutated"},
  (job:ReturnType<typeof fixture>)=>{job.analysisSnapshot.answerProvenance[job.queryResults[0].id].sourceEvidence.responseMetadata=responseMetadata({finishReason:"length"})},
  (job:ReturnType<typeof fixture>)=>{delete job.analysisSnapshot.answerProvenance[job.queryResults[0].id]},
 ]
 for(const mutate of mutations){const job=fixture();mutate(job);const platform=currentEntitySoV(job)!.groups[0].platforms[0];expect(platform.answered).toBe(1);expect(platform.complete).toBe(false);expect(platform.members.every(member=>member.share===null)).toBe(true)}
 const job=fixture();job.queryResults.push({...job.queryResults[0]});expect(currentEntitySoV(job)).toBeNull()
})
it("treats malformed or oversized saved JSON as unavailable without trusting extra fields",()=>{
 const job=fixture()
 for(const raw of [[],{...job.analysisSnapshot.entityComparisonPanel,groups:Array(31).fill(job.analysisSnapshot.entityComparisonPanel.groups[0])},{...job.analysisSnapshot.entityComparisonPanel,admitted:true}])expect(currentEntitySoV({...job,analysisSnapshot:{...job.analysisSnapshot,entityComparisonPanel:raw}})).toBeNull()
 expect(currentEntitySoV({...job,analysisSnapshot:null})).toBeNull()
})

it("uses the same fresh SoV evidence and notes in standard delivery and BASIC",()=>{
 const base=fixture(),job={...base,tier:"BASIC",analysisSnapshot:{...base.analysisSnapshot,comparisonSelection:"prospective"}}
 const delivered=reportDelivery(job),basic=basicAnalysisForJob(job,delivered.payload)!
 expect(delivered.payload.evidence.entitySoV).toEqual(currentEntitySoV(job))
 expect(JSON.stringify(delivered.payload)).not.toContain("SAVED_FALSE_SOV")
 const notes=delivered.notes.filter(note=>note.includes("сумма присутствий 3"))
 expect(notes).toHaveLength(2);expect(basic.limitations).toEqual(expect.arrayContaining(notes))
 job.queryResults[0].response="Rival"
 const fresh=reportDelivery(job)
 expect(fresh.payload.fingerprint).not.toBe(delivered.payload.fingerprint)
 expect(currentEntitySoV(job)?.groups[0].platforms[0].members.every(member=>member.share===null)).toBe(true)
 expect(fresh.notes.some(note=>note.includes("N/A"))).toBe(true)
})
