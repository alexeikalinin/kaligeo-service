import {expect,it} from "vitest"
import {assessRecommendationAdmission,recommendationArtifactHash,trustedRecommendationAdmission,recommendationAdmissionPolicyHash,selectRecommendationApplicability,trustedRecommendationApplicability,recommendationPolicyHashForReview} from "@/lib/quality/recommendation-admission"
import {calculateRecommendationMetrics,readRecommendationMetrics,recommendationNotes,recommendationAnswerSetHash} from "@/lib/analysis/recommendation-metrics"
import {RECOMMENDATION_VERSION} from "@/lib/analysis/recommendation-evidence"
import type {QuestionCard} from "@/lib/questions/question-cards"
const scope={language:"ru" as const,businessProfile:"retailer" as const},now=new Date("2026-12-04T00:00:00Z")
const hash=(value:string)=>recommendationArtifactHash(value)
/** Synthetic verifier fixture only. It is never registered in production trust. */
function fixture(){
 const protocol={version:"recommendation-validation-protocol-v1",rulesVersion:RECOMMENDATION_VERSION,scope,registeredAt:"2026-11-01T00:00:00Z",thresholds:{minHeldoutCases:50,minClassSupport:10,minPrecision:.95,minRecall:.9,minMacroF1:.9,minRankCases:10,minRankAccuracy:.9,maxAbstentionRate:.1}}
 const evaluation={version:"recommendation-admission-evaluation-v1",rulesVersion:RECOMMENDATION_VERSION,scope,corpusHash:hash("corpus"),firstLabelsHash:hash("first"),secondLabelsHash:hash("second"),annotationSource:"human_independent",leakageChecked:true,heldoutCases:50,annotatedHeldout:50,humanAbstentions:0,classes:["absent","recommended","not_recommended","mentioned","unknown"].map(label=>({label,support:10,predicted:10,precision:1,recall:1})),rankSupport:10,rankAccuracy:1}
 const artifact={version:"recommendation-admission-v1",rulesVersion:RECOMMENDATION_VERSION,scope,protocolHash:recommendationArtifactHash(protocol),frozen:{corpusHash:evaluation.corpusHash,firstLabelsHash:evaluation.firstLabelsHash,secondLabelsHash:evaluation.secondLabelsHash,evaluationHash:recommendationArtifactHash(evaluation)},corpusFrozenAt:"2026-11-02T00:00:00Z",labelsSealedAt:"2026-11-03T00:00:00Z",evaluatedAt:"2026-11-04T00:00:00Z",validUntil:"2027-01-01T00:00:00Z",evaluation,review:{firstAnnotatorId:"first",secondAnnotatorId:"second",ruleAuthorId:"rule-author",reviewerId:"external-reviewer",reviewedAt:"2026-11-05T00:00:00Z",recordHash:hash("review-record"),realDataVerified:true,privacyReviewed:true,independenceVerified:true}}
 return{artifact,protocol}
}
const assess=(artifact:ReturnType<typeof fixture>["artifact"],protocol=fixture().protocol)=>assessRecommendationAdmission(artifact,{protocols:[protocol],artifactDigests:[recommendationArtifactHash(artifact)]},scope,now)
it("keeps production pending even for a self-attested perfect JSON artifact",()=>{
 const {artifact,protocol}=fixture()
 expect(assessRecommendationAdmission(artifact,{protocols:[protocol],artifactDigests:[]},scope,now).status).toBe("pending")
 expect(trustedRecommendationAdmission(scope).status).toBe("pending")
 expect(trustedRecommendationAdmission(artifact).status).toBe("pending")
 expect(recommendationAdmissionPolicyHash()).toMatch(/^[a-f0-9]{64}$/)
})
it("requires separate code-owned protocol trust and checks bounded scope/current rules",()=>{
 const {artifact,protocol}=fixture()
 expect(assess(artifact,protocol)).toMatchObject({status:"admitted",scope})
 expect(assessRecommendationAdmission(artifact,{protocols:[],artifactDigests:[recommendationArtifactHash(artifact)]},scope,now).reasons).toContain("protocol-not-code-owned-preregistered")
 expect(assessRecommendationAdmission(artifact,{protocols:[protocol],artifactDigests:[recommendationArtifactHash(artifact)]},{...scope,language:"en"},now).reasons).toContain("evaluation-scope-mismatch")
 artifact.rulesVersion="recommendation-rules-v1";expect(assess(artifact).reasons).toContain("rules-version-mismatch")
})
it("rejects frozen-hash drift and evaluation tampering even with an explicit verifier trust entry",()=>{
 const {artifact}=fixture();artifact.frozen.corpusHash=hash("different")
 expect(assess(artifact).reasons).toContain("frozen-evidence-mismatch")
 const next=fixture().artifact;next.evaluation.rankAccuracy=.5
 expect(assess(next).reasons).toContain("frozen-evidence-mismatch")
})
it("requires independent identities, preregistration before collection and an active validity window",()=>{
 const a=fixture().artifact;a.review.reviewerId=a.review.ruleAuthorId
 expect(assess(a).reasons).toContain("independent-review-provenance-unverified")
 const b=fixture().artifact;b.corpusFrozenAt="2026-10-31T00:00:00Z"
 expect(assess(b).reasons).toContain("preregistration-chronology-or-validity-failed")
 const c=fixture().artifact;c.validUntil="2026-11-30T00:00:00Z"
 expect(assess(c).reasons).toContain("preregistration-chronology-or-validity-failed")
})
it("rejects insufficient coverage, contradictory confusion counts and failing preregistered quality",()=>{
 const a=fixture().artifact;a.evaluation.annotatedHeldout=49;a.frozen.evaluationHash=recommendationArtifactHash(a.evaluation)
 expect(assess(a).reasons).toContain("incomplete-or-inconsistent-heldout")
 const b=fixture().artifact;b.evaluation.classes[0].precision=.9;b.frozen.evaluationHash=recommendationArtifactHash(b.evaluation)
 expect(assess(b).reasons).toContain("inconsistent-quality-counts")
 const c=fixture().artifact;for(const row of c.evaluation.classes.slice(0,2)){row.precision=.8;row.recall=.8};c.frozen.evaluationHash=recommendationArtifactHash(c.evaluation)
 expect(assess(c).reasons).toContain("preregistered-quality-thresholds-not-met")
})
function current(){return{rows:[{id:"r",query:"q",platform:"CHATGPT",response:"Рекомендуем Brand."}],cards:[{query:"q",decision:"accept",measurementIntent:"recommendation",mentionRule:{metric:"company",names:["Brand"]}} as QuestionCard],platforms:["CHATGPT"],quality:[{query:"q",platform:"CHATGPT",usable:true}]}}
it("ignores forged saved admission and counters and recomputes from current eligible answers",()=>{
 const c=current(),saved=calculateRecommendationMetrics(c.rows,c.cards,c.platforms,c.quality)
 const forged={...saved,validation:"admitted",admission:{...saved.admission,status:"admitted",artifactHash:hash("fake")},platforms:[{recommended:999,recommendationRate:100}]}
 c.rows[0].response="Other"
 const read=readRecommendationMetrics(forged,c)!
 expect(read.validation).toBe("experimental");expect(read.admission.status).toBe("pending")
 expect(read.platforms[0]).toMatchObject({recommended:0,recommendationRate:0})
 expect(recommendationNotes({recommendationMetrics:forged},c)[0]).toContain("Экспериментальная")
})
it("fails closed for missing current context, legacy rules, changed panel and ambiguous eligibility",()=>{
 const c=current(),saved=calculateRecommendationMetrics(c.rows,c.cards,c.platforms,c.quality)
 expect(readRecommendationMetrics(saved)).toBeNull()
 expect(readRecommendationMetrics({...saved,version:"recommendation-rules-v1"},c)).toBeNull()
 expect(readRecommendationMetrics({...saved,panelHash:hash("changed")},c)).toBeNull()
 c.quality.push({...c.quality[0],usable:false})
 expect(readRecommendationMetrics(saved,c)?.platforms[0].recommendationRate).toBeNull()
 expect(recommendationNotes({recommendationMetrics:saved}).join(" ")).toContain("N/A")
})

it("binds reviewed applicability to exact job, business map, panel and current answer set and rejects future or ambiguous records",()=>{
 const context={jobId:"job-a",businessMapHash:hash("business"),panelHash:hash("panel"),answerSetHash:hash("answers")}
 const record={version:"recommendation-applicability-v1",context,scope,reviewRecordHash:hash("scope-review"),reviewedAt:"2026-12-03T00:00:00Z"}
 expect(selectRecommendationApplicability(context,[record],now)).toEqual(scope)
 for(const field of ["jobId","businessMapHash","panelHash","answerSetHash"] as const){
  expect(selectRecommendationApplicability({...context,[field]:field==="jobId"?"other-job":hash("other")},[record],now)).toBeNull()
 }
 expect(selectRecommendationApplicability(context,[record,record],now)).toBeNull()
 expect(selectRecommendationApplicability(context,[{...record,reviewedAt:"2026-12-05T00:00:00Z"}],now)).toBeNull()
 expect(trustedRecommendationApplicability(context)).toBeNull()
})
it("keeps policy fingerprints stable within a decision phase and invalidates exactly at expiry or activation",()=>{
 const {artifact,protocol}=fixture(),registry={protocols:[protocol],artifacts:[{artifact,digest:recommendationArtifactHash(artifact)}],applicability:[]}
 const policy=(time:string)=>recommendationPolicyHashForReview(registry,new Date(time))
 expect(policy("2026-12-04T00:00:00Z")).toBe(policy("2026-12-31T23:59:59Z"))
 expect(policy("2026-12-31T23:59:59Z")).not.toBe(policy(artifact.validUntil))
 expect(policy(artifact.validUntil)).toBe(policy("2027-01-02T00:00:00Z"))
 const context={jobId:"job-a",businessMapHash:hash("business"),panelHash:hash("panel"),answerSetHash:hash("answers")}
 const future={protocols:[],artifacts:[],applicability:[{version:"recommendation-applicability-v1",context,scope,reviewRecordHash:hash("review"),reviewedAt:"2026-12-05T00:00:00Z"}]}
 expect(recommendationPolicyHashForReview(future,now)).not.toBe(recommendationPolicyHashForReview(future,new Date("2026-12-05T00:00:00Z")))
 expect(recommendationAdmissionPolicyHash(now)).toBe(recommendationAdmissionPolicyHash(new Date("2030-01-01T00:00:00Z")))
})

it("hashes only semantic answer/eligibility fields independent of loader metadata and ordering",()=>{
 const c=current(),rows=[...c.rows,{...c.rows[0],id:"second",response:"Other"}],quality=[...c.quality,{...c.quality[0],platform:"GEMINI"}]
 const expected=recommendationAnswerSetHash(rows,quality)
 expect(recommendationAnswerSetHash(rows.map(row=>({...row,createdAt:new Date(),sentiment:"positive"})).reverse(),quality.map(row=>({...row,providerMetadata:{ignored:true}})).reverse())).toBe(expected)
 expect(recommendationAnswerSetHash(rows.map(row=>({...row,response:row.response+" changed"})),quality)).not.toBe(expected)
 expect(recommendationAnswerSetHash(rows,quality.map(row=>({...row,usable:false})))).not.toBe(expected)
})


it("rejects class marginals that cannot belong to any multiclass confusion matrix",()=>{
 const {artifact}=fixture()
 // Every other class is perfect. One error in class 0 must also affect another
 // class; precision/recall integer checks alone previously accepted this input.
 artifact.evaluation.classes[0].precision=.9
 artifact.evaluation.classes[0].recall=.9
 artifact.frozen.evaluationHash=recommendationArtifactHash(artifact.evaluation)
 expect(assess(artifact).reasons).toContain("unrealizable-quality-confusion")
})
it("accepts realizable paired errors when independently registered thresholds allow them",()=>{
 const {artifact,protocol}=fixture()
 for(const c of artifact.evaluation.classes.slice(0,2)){c.precision=.9;c.recall=.9}
 protocol.thresholds.minPrecision=.9
 artifact.protocolHash=recommendationArtifactHash(protocol)
 artifact.frozen.evaluationHash=recommendationArtifactHash(artifact.evaluation)
 expect(assess(artifact,protocol).status).toBe("admitted")
})
it("rejects more ranked cases than human labels that permit ranks",()=>{
 const {artifact}=fixture()
 artifact.evaluation.rankSupport=21
 artifact.frozen.evaluationHash=recommendationArtifactHash(artifact.evaluation)
 expect(assess(artifact).reasons).toContain("rank-support-outside-ranked-labels")
})
