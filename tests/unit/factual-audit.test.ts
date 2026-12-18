import { mapHash } from "@/lib/questions/business-map"
import { expect, it } from "vitest"
import { applyFactOperation, factOperationSchema, readFactualAudit, responseHash } from "@/lib/facts/journal"
import { factualMetrics, factualMetricsForSnapshot, factsNotes } from "@/lib/analysis/fact-metrics"
import { approvedRegistry, registeredClaim, factAnswer, factContext, factMap, reviewInput } from "@/tests/fixtures/factual-audit"
it("keeps factual accuracy N/A until an explicit adjudication and preserves claim provenance",()=>{
 const a=registeredClaim(),c=a.claims[0]
 expect(c.answer.hash).toBe(responseHash(factAnswer.response));expect(c.answer.timeBasis).toBe("projection-recorded-time")
 expect(factualMetrics(a)).toMatchObject({registeredClaims:1,pending:1,factualAccuracy:null,resolutionRate:0})
 const next=applyFactOperation(a,{operation:"review-claim",revision:a.revision,claimId:c.id,verdict:"correct",...reviewInput},factContext)
 expect(factualMetrics(next)).toMatchObject({correct:1,factualAccuracy:100,reviewCoverage:100,resolvedFactCoverage:100})
 expect(a.reviews).toHaveLength(0)
 expect(factsNotes({factualAudit:next,businessMap:factMap,businessMapReview:{state:"approved",hash:mapHash(factMap)}},[factAnswer]).join(" ")).toContain("не независимый heldout")
})
it("keeps unresolved separate from contradictions and uses the latest append-only review",()=>{
 let a=registeredClaim();const claimId=a.claims[0].id
 a=applyFactOperation(a,{operation:"review-claim",revision:a.revision,claimId,verdict:"contradicted",...reviewInput},factContext)
 expect(factualMetrics(a)).toMatchObject({contradicted:1,factualAccuracy:0})
 a=applyFactOperation(a,{operation:"review-claim",revision:a.revision,claimId,verdict:"unresolved",...reviewInput},factContext)
 expect(a.reviews).toHaveLength(2)
 expect(factualMetrics(a)).toMatchObject({correct:0,contradicted:0,unresolved:1,factualAccuracy:null,resolvedFactCoverage:0})
})
it("does not approve or register invented fact sources, answer spans or unsupported entities",()=>{
 const a=approvedRegistry(),sourceId=a.sources[0].id
 expect(()=>applyFactOperation(a,{operation:"draft-fact",revision:a.revision,factId:"x",entityId:"other",predicate:"p",value:"v",sourceId,sourceQuote:"Адрес: Минск.",validFrom:"2026-01-01T00:00:00Z",validUntil:null},factContext)).toThrow("scope")
 expect(()=>applyFactOperation(a,{operation:"draft-fact",revision:a.revision,factId:"x",entityId:"brand",predicate:"p",value:"v",sourceId,sourceQuote:"Invented source quote",validFrom:"2026-01-01T00:00:00Z",validUntil:null},factContext)).toThrow("quote")
 expect(()=>applyFactOperation(a,{operation:"register-claim",revision:a.revision,factId:"address",factVersion:1,answerKind:"query-result",answerId:"answer",start:0,end:3,quote:"wrong"},factContext)).toThrow("span")
 expect(()=>applyFactOperation({...a,factApprovals:[]},{operation:"register-claim",revision:a.revision,factId:"address",factVersion:1,answerKind:"query-result",answerId:"answer",start:0,end:factAnswer.response.length,quote:factAnswer.response},factContext)).toThrow("approval")
})
it("rejects stale revisions, duplicate spans and changed saved responses",()=>{
 const a=registeredClaim(),c=a.claims[0]
 expect(()=>applyFactOperation(a,{operation:"review-claim",revision:a.revision-1,claimId:c.id,verdict:"correct",...reviewInput},factContext)).toThrow("Revision")
 expect(()=>applyFactOperation(a,{operation:"register-claim",revision:a.revision,factId:"address",factVersion:1,answerKind:"query-result",answerId:"answer",start:0,end:c.end,quote:c.quote},factContext)).toThrow("already")
 expect(()=>applyFactOperation(a,{operation:"review-claim",revision:a.revision,claimId:c.id,verdict:"correct",...reviewInput},{...factContext,answer:{...factAnswer,response:"Адрес: Гродно."}})).toThrow("changed")
})
it("requires exact linked source URL and explicit review rather than same-domain cooccurrence",()=>{
 const a=registeredClaim(),claimId=a.claims[0].id,sourceId=a.sources[0].id
 expect(factualMetrics(a).sourceSupport).toMatchObject({expectedLinkedPairs:1,reviewedPairs:0,supportRate:null})
 const input={operation:"review-source-support" as const,revision:a.revision,claimId,sourceId,sourceQuote:"Адрес: Минск.",verdict:"supported" as const,...reviewInput}
 const otherAnswer={...factAnswer,links:[{url:"https://brand.test/unrelated",origin:"text_url" as const}]}
 const registry=approvedRegistry()
 const other=applyFactOperation(registry,{operation:"register-claim",revision:registry.revision,factId:"address",factVersion:1,answerKind:"query-result",answerId:factAnswer.id,start:0,end:factAnswer.response.length,quote:factAnswer.response},{...factContext,answer:otherAnswer})
 expect(()=>applyFactOperation(other,{...input,revision:other.revision,claimId:other.claims[0].id,sourceId:other.sources[0].id},{...factContext,answer:otherAnswer})).toThrow("same-domain")
 const next=applyFactOperation(a,input,factContext)
 expect(factualMetrics(next).sourceSupport).toMatchObject({reviewedPairs:1,reviewCoverage:100,textUrlReviewedPairs:1,nativeReviewedPairs:0,supportRate:100})
 expect(a.sourceReviews).toHaveLength(0)
})
it("applies fact versions by answer date and invalidates retrospective superseded bindings",()=>{
 let a=registeredClaim();a=applyFactOperation(a,{operation:"review-claim",revision:a.revision,claimId:a.claims[0].id,verdict:"correct",...reviewInput},factContext)
 a=applyFactOperation(a,{operation:"draft-fact",revision:a.revision,factId:"address",entityId:"brand",predicate:"office-address",value:"Гродно",sourceId:a.sources[0].id,sourceQuote:"Новый адрес: Гродно.",validFrom:"2026-11-22T00:00:00Z",validUntil:null},factContext)
 a=applyFactOperation(a,{operation:"approve-fact",revision:a.revision,factId:"address",factVersion:2,...reviewInput},factContext)
 expect(factualMetrics(a)).toMatchObject({approvedFacts:1,approvedFactVersions:2,correct:1,staleClaims:0})
 const retroactive=structuredClone(a);retroactive.facts[1].validFrom="2026-11-20T00:00:00Z"
 expect(factualMetrics(retroactive)).toMatchObject({staleClaims:1,registeredClaims:0,factualAccuracy:null})
})
it("does not accept machine-labelled review without a named human attestation",()=>{
 expect(factOperationSchema.safeParse({operation:"review-claim",revision:1,claimId:"c",verdict:"correct",reviewerName:"AI",rationale:"A model decided that the assertion is correct",humanAttestation:false}).success).toBe(false)
 expect(factualMetrics(readFactualAudit(null)).factualAccuracy).toBeNull()
 expect(factsNotes({factualAudit:{version:"corrupt"}})[0]).toContain("N/A")
})

it("invalidates a review if answer provenance changes even when its text is unchanged",()=>{
 const a=registeredClaim(),input={operation:"review-claim" as const,revision:a.revision,claimId:a.claims[0].id,verdict:"correct" as const,...reviewInput}
 for(const patch of [{platform:"CLAUDE"},{query:"Another question"},{runKey:"search:other"},{trial:1},{recordedAt:new Date("2026-11-22T10:00:00Z")}]){
  expect(()=>applyFactOperation(a,input,{...factContext,answer:{...factAnswer,...patch}})).toThrow("changed")
 }
})

it("gates public metrics by the current approved business map and never exposes raw registry records",()=>{
 let a=registeredClaim();a=applyFactOperation(a,{operation:"review-claim",revision:a.revision,claimId:a.claims[0].id,verdict:"correct",...reviewInput},factContext)
 const snapshot={factualAudit:a,businessMap:factMap,businessMapReview:{state:"approved",hash:mapHash(factMap)}}
 expect(factualMetricsForSnapshot(snapshot,[factAnswer])?.factualAccuracy).toBe(100)
 expect(factualMetricsForSnapshot({...snapshot,businessMap:{...factMap,unknowns:["scope changed"]}},[factAnswer])).toBeNull()
 expect(factualMetricsForSnapshot({...snapshot,businessMapReview:{state:"pending",hash:mapHash(factMap)}},[factAnswer])).toBeNull()
 expect(factsNotes({...snapshot,businessMapReview:{state:"pending"}},[factAnswer]).join(" ")).toContain("N/A")
 const json=JSON.stringify(factualMetricsForSnapshot(snapshot,[factAnswer]))
 expect(json).not.toContain("QA operator");expect(json).not.toContain("sourceQuote");expect(json).not.toContain("admin-session")
})
it("requires current exact answer provenance before publishing reviewed accuracy",()=>{
 let a=registeredClaim();a=applyFactOperation(a,{operation:"review-claim",revision:a.revision,claimId:a.claims[0].id,verdict:"correct",...reviewInput},factContext)
 const snapshot={factualAudit:a,businessMap:factMap,businessMapReview:{state:"approved",hash:mapHash(factMap)}}
 expect(factualMetricsForSnapshot(snapshot)).toBeNull()
 expect(factualMetricsForSnapshot(snapshot,[])).toBeNull()
 expect(factualMetricsForSnapshot(snapshot,[{...factAnswer,response:"Changed"}])).toBeNull()
 expect(factualMetricsForSnapshot(snapshot,[{...factAnswer,links:[]}])).toBeNull()
 expect(factsNotes(snapshot).join(" ")).toContain("не переданы")
})

it("invalidates factual accuracy and source support after captured evidence or exact source bindings change",()=>{
 let audit=registeredClaim();const claimId=audit.claims[0].id
 audit=applyFactOperation(audit,{operation:"review-claim",revision:audit.revision,claimId,verdict:"correct",...reviewInput},factContext)
 audit=applyFactOperation(audit,{operation:"review-source-support",revision:audit.revision,claimId,sourceId:audit.sources[0].id,sourceQuote:"Адрес: Минск.",verdict:"supported",...reviewInput},factContext)
 const snapshot=(factualAudit:typeof audit)=>({factualAudit,businessMap:factMap,businessMapReview:{state:"approved",hash:mapHash(factMap)}})
 expect(factualMetricsForSnapshot(snapshot(audit),[factAnswer])).toMatchObject({factualAccuracy:100,sourceSupport:{supportRate:100}})
 const mutations=[
  (a:typeof audit)=>{a.sources[0].text+=" Changed after review"},
  (a:typeof audit)=>{a.sources[0].text="Different source";a.sources[0].textHash=responseHash(a.sources[0].text)},
  (a:typeof audit)=>{a.sources[0].url="https://brand.test/unrelated";a.sources[0].finalUrl="https://brand.test/unrelated"},
  (a:typeof audit)=>{a.facts[0].sourceQuote="Invented quotation"},
  (a:typeof audit)=>{a.sourceReviews[0].sourceQuote="Invented support quotation"},
  (a:typeof audit)=>{a.sourceReviews[0].linkOrigin="provider_citation"},
  (a:typeof audit)=>{a.sourceReviews[0].linkUrl="https://brand.test/unrelated"},
  (a:typeof audit)=>{a.sources.push(structuredClone(a.sources[0]))},
  (a:typeof audit)=>{a.facts.push(structuredClone(a.facts[0]))},
 ]
 for(const mutate of mutations){
  const changed=structuredClone(audit);mutate(changed)
  expect(factualMetricsForSnapshot(snapshot(changed),[factAnswer])).toBeNull()
  expect(factsNotes(snapshot(changed),[factAnswer]).join(" ")).toContain("N/A")
  expect(()=>applyFactOperation(changed,{operation:"review-claim",revision:changed.revision,claimId,verdict:"correct",...reviewInput},factContext)).toThrow()
 }
 // Public checks are pure: the original evidence and manual review history survive.
 expect(audit.reviews).toHaveLength(1);expect(audit.sourceReviews).toHaveLength(1)
 expect(factualMetricsForSnapshot(snapshot(audit),[factAnswer])?.factualAccuracy).toBe(100)
})
it("rejects claim end offsets beyond the saved answer instead of accepting JavaScript slice clamping",()=>{
 const audit=approvedRegistry()
 expect(()=>applyFactOperation(audit,{operation:"register-claim",revision:audit.revision,factId:"address",factVersion:1,answerKind:"query-result",answerId:factAnswer.id,start:0,end:factAnswer.response.length+100,quote:factAnswer.response},factContext)).toThrow("span")
 const stale=registeredClaim();stale.claims[0].end=stale.claims[0].end+100
 const snapshot={factualAudit:stale,businessMap:factMap,businessMapReview:{state:"approved",hash:mapHash(factMap)}}
 expect(factualMetricsForSnapshot(snapshot,[factAnswer])).toBeNull()
})
