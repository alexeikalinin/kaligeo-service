import {createHash} from "node:crypto"
import {z} from "zod"
import {RECOMMENDATION_VERSION} from "../analysis/recommendation-evidence"

export const RECOMMENDATION_ADMISSION_VERSION="recommendation-admission-v1" as const
const digest=z.string().regex(/^[a-f0-9]{64}$/),at=z.string().datetime({offset:true}),id=z.string().regex(/^[a-zA-Z0-9_-]{2,100}$/)
const labels=["absent","recommended","not_recommended","mentioned","unknown"] as const
const scopeSchema=z.object({language:z.enum(["ru","en"]),businessProfile:z.enum(["local-service","retailer","b2b-product"])}).strict()
export type RecommendationEvaluationScope=z.infer<typeof scopeSchema>
const applicabilityContextSchema=z.object({jobId:z.string().min(1).max(150),businessMapHash:digest,panelHash:digest,answerSetHash:digest}).strict()
export type RecommendationApplicabilityContext=z.infer<typeof applicabilityContextSchema>
const applicabilitySchema=z.object({version:z.literal("recommendation-applicability-v1"),context:applicabilityContextSchema,scope:scopeSchema,reviewRecordHash:digest,reviewedAt:at}).strict()
const ratio=z.number().finite().min(0).max(1),positiveRatio=ratio.refine(value=>value>0)
const thresholds=z.object({minHeldoutCases:z.number().int().positive(),minClassSupport:z.number().int().positive(),minPrecision:positiveRatio,minRecall:positiveRatio,minMacroF1:positiveRatio,minRankCases:z.number().int().positive(),minRankAccuracy:positiveRatio,maxAbstentionRate:ratio}).strict()
const protocolSchema=z.object({version:z.literal("recommendation-validation-protocol-v1"),rulesVersion:z.string(),scope:scopeSchema,registeredAt:at,thresholds}).strict()
const evaluationSchema=z.object({version:z.literal("recommendation-admission-evaluation-v1"),rulesVersion:z.string(),scope:scopeSchema,corpusHash:digest,firstLabelsHash:digest,secondLabelsHash:digest,annotationSource:z.literal("human_independent"),leakageChecked:z.literal(true),heldoutCases:z.number().int().positive(),annotatedHeldout:z.number().int().nonnegative(),humanAbstentions:z.number().int().nonnegative(),classes:z.array(z.object({label:z.enum(labels),support:z.number().int().nonnegative(),predicted:z.number().int().nonnegative(),precision:ratio.nullable(),recall:ratio.nullable()}).strict()).length(5),rankSupport:z.number().int().nonnegative(),rankAccuracy:ratio.nullable()}).strict()
const artifactSchema=z.object({version:z.literal(RECOMMENDATION_ADMISSION_VERSION),rulesVersion:z.string(),scope:scopeSchema,protocolHash:digest,frozen:z.object({corpusHash:digest,firstLabelsHash:digest,secondLabelsHash:digest,evaluationHash:digest}).strict(),corpusFrozenAt:at,labelsSealedAt:at,evaluatedAt:at,validUntil:at,evaluation:evaluationSchema,review:z.object({firstAnnotatorId:id,secondAnnotatorId:id,ruleAuthorId:id,reviewerId:id,reviewedAt:at,recordHash:digest,realDataVerified:z.literal(true),privacyReviewed:z.literal(true),independenceVerified:z.literal(true)}).strict()}).strict()
const canonical=(value:unknown):string=>value===null||typeof value!=="object"?JSON.stringify(value):Array.isArray(value)?`[${value.map(canonical).join(",")}]`:`{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>`${JSON.stringify(key)}:${canonical(v)}`).join(",")}}`
export const recommendationArtifactHash=(value:unknown)=>createHash("sha256").update(canonical(value)).digest("hex")
export interface RecommendationAdmissionDecision {version:typeof RECOMMENDATION_ADMISSION_VERSION;rulesVersion:string;status:"pending"|"admitted";scope:RecommendationEvaluationScope|null;artifactHash:string|null;protocolHash:string|null;reasons:string[]}
const pending=(reason:string,scope:RecommendationEvaluationScope|null=null):RecommendationAdmissionDecision=>({version:RECOMMENDATION_ADMISSION_VERSION,rulesVersion:RECOMMENDATION_VERSION,status:"pending",scope,artifactHash:null,protocolHash:null,reasons:[reason]})

/** Pure verifier for maintainers/offline review. Passing this function alone is NOT production admission.
 * Trust lists are supplied here for verification tests; production uses the private code-owned registry below.
 */
export function assessRecommendationAdmission(raw:unknown,trust:{protocols:readonly unknown[];artifactDigests:readonly string[]},rawScope:unknown,now=new Date()):RecommendationAdmissionDecision{
 const parsedScope=scopeSchema.safeParse(rawScope)
 if(!parsedScope.success)return pending("evaluation-scope-unverified")
 const scope=parsedScope.data,parsed=artifactSchema.safeParse(raw)
 if(!parsed.success)return pending("invalid-admission-contract",scope)
 const artifact=parsed.data,artifactHash=recommendationArtifactHash(artifact)
 if(!trust.artifactDigests.includes(artifactHash))return pending("artifact-not-code-owned-reviewed",scope)
 if(artifact.rulesVersion!==RECOMMENDATION_VERSION||artifact.evaluation.rulesVersion!==RECOMMENDATION_VERSION)return pending("rules-version-mismatch",scope)
 if(canonical(scope)!==canonical(artifact.scope)||canonical(scope)!==canonical(artifact.evaluation.scope))return pending("evaluation-scope-mismatch",scope)
 const protocol=trust.protocols.map(value=>protocolSchema.safeParse(value)).find(result=>result.success&&recommendationArtifactHash(result.data)===artifact.protocolHash)
 if(!protocol?.success)return pending("protocol-not-code-owned-preregistered",scope)
 const p=protocol.data,e=artifact.evaluation,f=artifact.frozen,r=artifact.review
 if(p.rulesVersion!==RECOMMENDATION_VERSION||canonical(p.scope)!==canonical(scope))return pending("protocol-scope-or-version-mismatch",scope)
 if(f.corpusHash!==e.corpusHash||f.firstLabelsHash!==e.firstLabelsHash||f.secondLabelsHash!==e.secondLabelsHash||f.firstLabelsHash===f.secondLabelsHash||f.evaluationHash!==recommendationArtifactHash(e))return pending("frozen-evidence-mismatch",scope)
 if(new Set([r.firstAnnotatorId,r.secondAnnotatorId,r.ruleAuthorId,r.reviewerId]).size!==4)return pending("independent-review-provenance-unverified",scope)
 const times=[p.registeredAt,artifact.corpusFrozenAt,artifact.labelsSealedAt,artifact.evaluatedAt,r.reviewedAt,artifact.validUntil].map(Date.parse)
 if(!Number.isFinite(now.getTime())||times.some((time,index)=>index>0&&time<=times[index-1])||now.getTime()<times[4]||now.getTime()>=times[5])return pending("preregistration-chronology-or-validity-failed",scope)
 const scored=e.annotatedHeldout-e.humanAbstentions,t=p.thresholds
 if(e.annotatedHeldout!==e.heldoutCases||scored<=0||new Set(e.classes.map(c=>c.label)).size!==5||e.classes.reduce((sum,c)=>sum+c.support,0)!==scored||e.classes.reduce((sum,c)=>sum+c.predicted,0)!==scored||e.rankSupport>scored)return pending("incomplete-or-inconsistent-heldout",scope)
 if(e.classes.some(c=>{if(c.precision===null||c.recall===null)return false;const byPrecision=c.precision*c.predicted,byRecall=c.recall*c.support;return Math.abs(byPrecision-byRecall)>1e-8||Math.abs(byPrecision-Math.round(byPrecision))>1e-8||byPrecision>Math.min(c.support,c.predicted)})||e.rankAccuracy!==null&&Math.abs(e.rankAccuracy*e.rankSupport-Math.round(e.rankAccuracy*e.rankSupport))>1e-8)return pending("inconsistent-quality-counts",scope)
 // Marginal supports and per-class TP must describe one possible multiclass
 // confusion matrix. An error cannot be both an FN and an FP of the same class.
 // For the complete off-diagonal graph this condition is necessary/sufficient:
 // each class's FN + FP <= the total number of errors (all deficits integral).
 const truePositives=e.classes.map(c=>c.precision===null||c.recall===null?null:Math.round(c.precision*c.predicted))
 if(truePositives.every((tp):tp is number=>tp!==null)){
  const errors=scored-truePositives.reduce((sum,tp)=>sum+tp,0)
  if(e.classes.some((c,index)=>c.support+c.predicted-2*truePositives[index]>errors))return pending("unrealizable-quality-confusion",scope)
 }
 // Human ranks are accepted only for recommended/mentioned labels by intake.
 const rankable=e.classes.filter(c=>c.label==="recommended"||c.label==="mentioned").reduce((sum,c)=>sum+c.support,0)
 if(e.rankSupport>rankable)return pending("rank-support-outside-ranked-labels",scope)
 const macroF1=e.classes.reduce((sum,c)=>sum+(c.precision!==null&&c.recall!==null&&c.precision+c.recall>0?2*c.precision*c.recall/(c.precision+c.recall):0),0)/5
 if(e.heldoutCases<t.minHeldoutCases||e.humanAbstentions/e.heldoutCases>t.maxAbstentionRate||e.classes.some(c=>c.support<t.minClassSupport||c.precision===null||c.recall===null||c.precision<t.minPrecision||c.recall<t.minRecall)||macroF1<t.minMacroF1||e.rankSupport<t.minRankCases||e.rankAccuracy===null||e.rankAccuracy<t.minRankAccuracy)return pending("preregistered-quality-thresholds-not-met",scope)
 return{version:RECOMMENDATION_ADMISSION_VERSION,rulesVersion:RECOMMENDATION_VERSION,status:"admitted",scope,artifactHash,protocolHash:artifact.protocolHash,reasons:[]}
}

// Maintainer-reviewed source artifacts only. No env, database, job snapshot or request can add trust.
// Intentionally empty: no independent real gold/protocol review has been completed.
const REVIEWED_PROTOCOLS:readonly unknown[]=Object.freeze([])
const REVIEWED_ARTIFACTS:readonly {artifact:unknown;digest:string}[]=Object.freeze([])
const REVIEWED_APPLICABILITY:readonly unknown[]=Object.freeze([])
/** Pure selection helper for offline review/tests; production never accepts caller-owned records. */
export function selectRecommendationApplicability(rawContext:unknown,reviewedRecords:readonly unknown[],now=new Date()):RecommendationEvaluationScope|null{
 const context=applicabilityContextSchema.safeParse(rawContext)
 if(!context.success||!Number.isFinite(now.getTime()))return null
 const matches=reviewedRecords.map(value=>applicabilitySchema.safeParse(value)).filter(result=>result.success&&Date.parse(result.data.reviewedAt)<=now.getTime()&&canonical(result.data.context)===canonical(context.data))
 // Ambiguous duplicated approvals are not resolved by first/last row order.
 return matches.length===1&&matches[0].success?matches[0].data.scope:null
}
export function trustedRecommendationApplicability(rawContext:unknown){return selectRecommendationApplicability(rawContext,REVIEWED_APPLICABILITY)}
/** Offline policy digest helper. Decisions, rather than a ticking timestamp, invalidate
 * cached reports when a reviewed artifact expires or a future approval becomes active.
 * Caller-owned registries here never grant production admission. */
export function recommendationPolicyHashForReview(registry:{protocols:readonly unknown[];artifacts:readonly {artifact:unknown;digest:string}[];applicability:readonly unknown[]},now=new Date()){
 const decisions=registry.artifacts.map(candidate=>{
  const parsed=artifactSchema.safeParse(candidate.artifact)
  return assessRecommendationAdmission(candidate.artifact,{protocols:registry.protocols,artifactDigests:[candidate.digest]},parsed.success?parsed.data.scope:null,now)
 })
 const applicabilityActive=registry.applicability.map(value=>{const parsed=applicabilitySchema.safeParse(value);return parsed.success&&Number.isFinite(now.getTime())&&Date.parse(parsed.data.reviewedAt)<=now.getTime()})
 return recommendationArtifactHash({version:RECOMMENDATION_ADMISSION_VERSION,rulesVersion:RECOMMENDATION_VERSION,...registry,decisions,applicabilityActive})
}
export function recommendationAdmissionPolicyHash(now=new Date()){return recommendationPolicyHashForReview({protocols:REVIEWED_PROTOCOLS,artifacts:REVIEWED_ARTIFACTS,applicability:REVIEWED_APPLICABILITY},now)}
export function trustedRecommendationAdmission(rawScope?:unknown):RecommendationAdmissionDecision{
 const scope=scopeSchema.safeParse(rawScope)
 if(!scope.success)return pending("evaluation-scope-unverified")
 for(const candidate of REVIEWED_ARTIFACTS){const result=assessRecommendationAdmission(candidate.artifact,{protocols:REVIEWED_PROTOCOLS,artifactDigests:[candidate.digest]},scope.data);if(result.status==="admitted")return result}
 return pending("independent-review-not-completed",scope.data)
}
