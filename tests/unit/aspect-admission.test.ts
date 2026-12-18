import {expect,it} from "vitest"
import {ASPECT_SENTIMENT_VERSION,ASPECT_PUBLICATION_POLICY_VERSION} from "@/lib/analysis/aspect-sentiment"
import {assessAspectAdmission,aspectAdmissionArtifactHash as hash,trustedAspectAdmission,selectAspectApplicability,trustedAspectApplicability,aspectAdmissionPolicyHashForReview,aspectAdmissionPolicyHash} from "@/lib/quality/aspect-admission"
const scope={language:"ru" as const,businessProfile:"retailer" as const,aspect:"delivery" as const},now=new Date("2026-12-05T00:00:00Z")
const labels=["target_absent","not_expressed","positive","negative","conflicting","unknown"]
/** Synthetic verifier fixture only: these thresholds/data are not production trust. */
function fixture(){
 const protocol={version:"aspect-validation-protocol-v1",rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,scope,registeredAt:"2026-11-01T00:00:00Z",thresholds:{minHeldoutCases:60,minClassSupport:10,minPrecision:.95,minRecall:.9,minMacroF1:.9,maxHumanAbstentionRate:.05,maxModelUnknownRate:.2}}
 const evaluation={version:"aspect-admission-evaluation-v1",rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,scope,corpusHash:hash("corpus"),firstLabelsHash:hash("first"),secondLabelsHash:hash("second"),annotationSource:"human_independent",leakageChecked:true,heldoutCases:60,annotatedHeldout:60,humanAbstentions:0,confusion:labels.map(expected=>({expected,cells:labels.map(actual=>({actual,count:expected===actual?10:0}))}))}
 const artifact={version:"aspect-admission-v1",rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,scope,protocolHash:hash(protocol),frozen:{corpusHash:evaluation.corpusHash,firstLabelsHash:evaluation.firstLabelsHash,secondLabelsHash:evaluation.secondLabelsHash,evaluationHash:hash(evaluation)},corpusCollectedAt:"2026-11-02T00:00:00Z",corpusFrozenAt:"2026-11-03T00:00:00Z",holdoutOpenedAt:"2026-11-03T12:00:00Z",labelsSealedAt:"2026-11-04T00:00:00Z",evaluatedAt:"2026-11-05T00:00:00Z",validUntil:"2027-01-01T00:00:00Z",evaluation,review:{firstAnnotatorId:"first",secondAnnotatorId:"second",ruleAuthorId:"author",reviewerId:"reviewer",reviewedAt:"2026-11-06T00:00:00Z",recordHash:hash("review-record"),realDataVerified:true,privacyReviewed:true,independenceVerified:true,perAspectEvaluationVerified:true,publicationPolicyReviewed:true,holdoutIsolationReviewed:true}}
 return{protocol,artifact}
}
const assess=(artifact:ReturnType<typeof fixture>["artifact"],protocol=fixture().protocol)=>assessAspectAdmission(artifact,{protocols:[protocol],artifactDigests:[hash(artifact)]},scope,now)
it("keeps production pending and requires separate code-owned artifact/protocol trust even for perfect self-attestation",()=>{
 const {artifact,protocol}=fixture()
 expect(assess(artifact,protocol)).toMatchObject({status:"admitted",quality:{macroF1:1,modelUnknownRate:1/6}})
 expect(assessAspectAdmission(artifact,{protocols:[protocol],artifactDigests:[]},scope,now).status).toBe("pending")
 expect(assessAspectAdmission(artifact,{protocols:[],artifactDigests:[hash(artifact)]},scope,now).reasons).toContain("aspect-protocol-not-code-owned-preregistered")
 expect(trustedAspectAdmission(scope).status).toBe("pending")
 expect(trustedAspectAdmission(artifact).status).toBe("pending")
})
it("binds version/scope/frozen evidence and rejects caller-supplied scores or extra authority",()=>{
 const {artifact}=fixture()
 expect(assessAspectAdmission(artifact,{protocols:[fixture().protocol],artifactDigests:[hash(artifact)]},{...scope,aspect:"price"},now).reasons).toContain("aspect-evaluation-scope-mismatch")
 const stale=fixture().artifact;stale.rulesVersion="old";expect(assess(stale).reasons).toContain("aspect-rules-version-mismatch")
 const changed=fixture().artifact;changed.evaluation.confusion[0].cells[0].count=9
 expect(assess(changed).reasons).toContain("frozen-aspect-evidence-mismatch")
 const same=fixture().artifact;same.frozen.secondLabelsHash=same.frozen.firstLabelsHash;same.evaluation.secondLabelsHash=same.evaluation.firstLabelsHash;same.frozen.evaluationHash=hash(same.evaluation)
 expect(assess(same).reasons).toContain("frozen-aspect-evidence-mismatch")
 expect(assess({...artifact,evaluation:{...artifact.evaluation,precision:1}} as never).reasons).toContain("invalid-aspect-admission-contract")
})
it("requires four independent identities, preregistration before heldout access, review not in future and unexpired validity",()=>{
 const same=fixture().artifact;same.review.reviewerId=same.review.ruleAuthorId
 expect(assess(same).reasons).toContain("independent-aspect-review-unverified")
 const early=fixture().artifact;early.holdoutOpenedAt="2026-10-31T00:00:00Z"
 expect(assess(early).reasons).toContain("aspect-preregistration-chronology-or-validity-failed")
 const late=fixture().artifact;late.review.reviewedAt="2026-12-06T00:00:00Z"
 expect(assess(late).reasons).toContain("aspect-preregistration-chronology-or-validity-failed")
 const expired=fixture().artifact;expired.validUntil=now.toISOString()
 expect(assess(expired).reasons).toContain("aspect-preregistration-chronology-or-validity-failed")
})
it("rejects incomplete heldout and impossible/duplicate confusion counts rather than trusting reported metrics",()=>{
 for(const mutate of [(a:ReturnType<typeof fixture>["artifact"])=>a.evaluation.annotatedHeldout=59,(a:ReturnType<typeof fixture>["artifact"])=>a.evaluation.humanAbstentions=61,(a:ReturnType<typeof fixture>["artifact"])=>a.evaluation.confusion[0].cells[0].count=11,(a:ReturnType<typeof fixture>["artifact"])=>a.evaluation.confusion[0].expected="negative",(a:ReturnType<typeof fixture>["artifact"])=>a.evaluation.confusion[0].cells[0].actual="negative"]){
  const a=fixture().artifact;mutate(a);a.frozen.evaluationHash=hash(a.evaluation)
  expect(assess(a).reasons).toContain("incomplete-or-inconsistent-aspect-heldout")
 }
 const bad=fixture().artifact;bad.evaluation.confusion[0].cells[0].count=-1;bad.frozen.evaluationHash=hash(bad.evaluation)
 expect(assess(bad).reasons).toContain("invalid-aspect-admission-contract")
})
it("derives failed quality from integer confusion and uses only frozen preregistered thresholds",()=>{
 const {artifact,protocol}=fixture()
 artifact.evaluation.confusion[2].cells[2].count=8;artifact.evaluation.confusion[2].cells[3].count=2;artifact.frozen.evaluationHash=hash(artifact.evaluation)
 expect(assess(artifact,protocol).reasons).toContain("preregistered-aspect-quality-thresholds-not-met")
 const lowered={...protocol,thresholds:{...protocol.thresholds,minPrecision:.1,minRecall:.1,minMacroF1:.1}}
 expect(assess(artifact,lowered).reasons).toContain("aspect-protocol-not-code-owned-preregistered")
 const unknown=fixture();unknown.protocol.thresholds.maxModelUnknownRate=.1;unknown.artifact.protocolHash=hash(unknown.protocol)
 expect(assess(unknown.artifact,unknown.protocol).reasons).toContain("preregistered-aspect-quality-thresholds-not-met")
})
it("binds applicability to exact job/map/panel/answer hashes and aspect; ambiguous/future records cannot select scope",()=>{
 const context={jobId:"job-a",businessMapHash:hash("map"),panelHash:hash("panel"),answerSetHash:hash("answers"),aspect:"delivery"},record={version:"aspect-applicability-v1",context,scope,reviewRecordHash:hash("record"),reviewedAt:"2026-12-04T00:00:00Z"}
 expect(selectAspectApplicability(context,[record],now)).toEqual(scope)
 for(const field of ["jobId","businessMapHash","panelHash","answerSetHash","aspect"]){expect(selectAspectApplicability({...context,[field]:field==="aspect"?"price":field==="jobId"?"other":hash("other")},[record],now)).toBeNull()}
 expect(selectAspectApplicability(context,[record,record],now)).toBeNull()
 expect(selectAspectApplicability(context,[{...record,reviewedAt:"2026-12-06T00:00:00Z"}],now)).toBeNull()
 expect(selectAspectApplicability(context,[{...record,scope:{...scope,aspect:"price"}}],now)).toBeNull()
 expect(trustedAspectApplicability(context)).toBeNull()
})
it("keeps production policy stable but changes reviewed phase fingerprints at expiry and applicability activation",()=>{
 const {artifact,protocol}=fixture(),registry={protocols:[protocol],artifacts:[{artifact,digest:hash(artifact)}],applicability:[]}
 const policy=(time:string)=>aspectAdmissionPolicyHashForReview(registry,new Date(time))
 expect(policy("2026-12-05T00:00:00Z")).toBe(policy("2026-12-31T00:00:00Z"))
 expect(policy("2026-12-31T00:00:00Z")).not.toBe(policy(artifact.validUntil))
 expect(policy(artifact.validUntil)).toBe(policy("2027-01-02T00:00:00Z"))
 expect(aspectAdmissionPolicyHash(now)).toBe(aspectAdmissionPolicyHash(new Date("2030-01-01T00:00:00Z")))
 const context={jobId:"job-a",businessMapHash:hash("map"),panelHash:hash("panel"),answerSetHash:hash("answers"),aspect:"delivery"},record={version:"aspect-applicability-v1",context,scope,reviewRecordHash:hash("record"),reviewedAt:"2026-12-06T00:00:00Z"}
 expect(aspectAdmissionPolicyHashForReview({...registry,applicability:[record]},now)).not.toBe(aspectAdmissionPolicyHashForReview({...registry,applicability:[record]},new Date(record.reviewedAt)))
})

it("binds protocol, frozen evaluation and reviewed artifact to the current publication policy",()=>{
 for(const field of ["artifact","evaluation","protocol"]){
  const {artifact,protocol}=fixture()
  if(field==="artifact")(artifact as unknown as Record<string,unknown>).publicationPolicyVersion="old-policy"
  if(field==="evaluation"){(artifact.evaluation as unknown as Record<string,unknown>).publicationPolicyVersion="old-policy";artifact.frozen.evaluationHash=hash(artifact.evaluation)}
  if(field==="protocol"){(protocol as unknown as Record<string,unknown>).publicationPolicyVersion="old-policy";artifact.protocolHash=hash(protocol)}
  expect(assess(artifact,protocol).status).toBe("pending")
 }
 const {artifact}=fixture();(artifact.review as unknown as Record<string,unknown>).publicationPolicyReviewed=false
 expect(assess(artifact).reasons).toContain("invalid-aspect-admission-contract")
 const missing=fixture();delete (missing.artifact as unknown as Record<string,unknown>).publicationPolicyVersion
 expect(assess(missing.artifact).status).toBe("pending")
})

it("permits pre-existing untouched heldout while requiring reviewed isolation before any access",()=>{
 const {artifact,protocol}=fixture();artifact.corpusCollectedAt="2020-01-01T00:00:00Z"
 expect(assess(artifact,protocol).status).toBe("admitted")
 const noIsolation=structuredClone(artifact);(noIsolation.review as unknown as Record<string,unknown>).holdoutIsolationReviewed=false
 expect(assess(noIsolation,protocol).reasons).toContain("invalid-aspect-admission-contract")
 const missingIsolation=structuredClone(artifact);delete (missingIsolation.review as unknown as Record<string,unknown>).holdoutIsolationReviewed
 expect(assess(missingIsolation,protocol).status).toBe("pending")
 const previouslyOpened=structuredClone(artifact);previouslyOpened.holdoutOpenedAt="2026-10-31T00:00:00Z"
 expect(assess(previouslyOpened,protocol).reasons).toContain("aspect-preregistration-chronology-or-validity-failed")
 const beforeFreeze=structuredClone(artifact);beforeFreeze.holdoutOpenedAt="2026-11-02T12:00:00Z"
 expect(assess(beforeFreeze,protocol).status).toBe("pending")
 const collectedAfterFreeze=structuredClone(artifact);collectedAfterFreeze.corpusCollectedAt="2026-11-04T00:00:00Z"
 expect(assess(collectedAfterFreeze,protocol).status).toBe("pending")
 const alreadySealed=structuredClone(artifact);alreadySealed.holdoutOpenedAt=alreadySealed.labelsSealedAt
 expect(assess(alreadySealed,protocol).status).toBe("pending")
})
