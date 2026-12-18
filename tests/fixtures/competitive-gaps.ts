import { factMap,approvedRegistry,factContext } from "@/tests/fixtures/factual-audit"
import { applyFactOperation,captureFactSource } from "@/lib/facts/journal"
import { mapHash } from "@/lib/questions/business-map"
import { createCompetitiveGapScope } from "@/lib/analysis/competitive-gap-evidence"
import { readCompetitiveGapOperator,type GapOperation } from "@/lib/competitive-gaps/service"

export function competitiveGapFixture(){
 let audit=approvedRegistry()
 const rival=captureFactSource({url:"https://rival.test/product",status:200,headers:{"content-type":"text/html"},body:"<p>Интеграция ERP включена.</p>",redirects:[]},"https://rival.test/product",factContext.now)
 audit=applyFactOperation(audit,{operation:"capture-source",revision:audit.revision,url:rival.url},{...factContext,source:rival})
 const job={id:"gap-job",status:"COMPLETED",websiteUrl:"https://brand.test",competitors:["Rival"],analysisSnapshot:{businessMap:factMap,businessMapReview:{state:"approved",hash:mapHash(factMap)},factualAudit:audit}}
 const ctx=readCompetitiveGapOperator(job),own=ctx.captures[0],other=ctx.captures[1]
 const scope=createCompetitiveGapScope({version:"competitive-gap-scope-v1",topic:"ERP",target:{...ctx.targets[0],origin:"https://brand.test/",sourceIds:[own.id],actionSourceId:own.id},competitor:{...ctx.competitors[0],origin:"https://rival.test/",sourceIds:[other.id]}})
 const ref=(source:typeof own)=>({sourceId:source.id,textHash:source.textHash,rawHash:source.rawHash,capturedAt:source.capturedAt})
 const input:GapOperation={operation:"record-review",revision:0,scope,participantAttestation:true,review:{version:"competitive-gap-review-v1",humanAttestation:true,rationale:"Проверяющий сопоставил смысл темы и полные выбранные страницы.",competitorSupport:[{...ref(other),quote:other.text,start:0,end:other.text.length}],targetReview:{result:"not-observed-in-selected-captures",captures:[ref(own)],coverageRationale:"Проверяющий прочитал полный выбранный снимок страницы клиента."}}}
 return{job,input}
}

/** Synthetic trusted-path snapshot for read-only UI/export regression; not real human evidence. */
export function reviewedCompetitiveGapFixture(){
 const {job,input}=competitiveGapFixture()
 const {hash:expectedHash,...rawScope}=input.scope as ReturnType<typeof createCompetitiveGapScope>
 const scope=createCompetitiveGapScope(rawScope)
 if(scope.hash!==expectedHash)throw Error("Synthetic fixture scope changed")
 const at="2026-11-22T12:00:00.000Z",actor="admin-session"
 const review={...input.review,scopeHash:scope.hash,reviewedAt:at,reviewerId:actor}
 const registry={version:"competitive-gap-registry-v1",revision:1,entries:[{id:"synthetic-review",jobId:job.id,businessMapHash:mapHash(factMap),scope,review,recordedAt:at,actor,participantAttestation:true}]}
 return{job:{...job,analysisSnapshot:{...job.analysisSnapshot,competitiveGaps:registry}},input}
}
