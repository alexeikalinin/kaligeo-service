import {createHash} from "node:crypto"
import {z} from "zod"
import {ASPECT_SENTIMENT_VERSION,ASPECT_PUBLICATION_POLICY_VERSION} from "../analysis/aspect-sentiment"

export const ASPECT_ADMISSION_VERSION="aspect-admission-v1" as const
const aspects=["delivery","support","price","reliability"] as const
const labels=["target_absent","not_expressed","positive","negative","conflicting","unknown"] as const
const digest=z.string().regex(/^[a-f0-9]{64}$/),at=z.string().datetime({offset:true}),id=z.string().regex(/^[A-Za-z0-9_-]{2,100}$/)
const count=z.number().int().nonnegative().max(10000000),ratio=z.number().finite().min(0).max(1),positiveRatio=ratio.refine(value=>value>0)
const scopeSchema=z.object({language:z.enum(["ru","en"]),businessProfile:z.enum(["local-service","retailer","b2b-product"]),aspect:z.enum(aspects)}).strict()
export type AspectAdmissionScope=z.infer<typeof scopeSchema>
const contextSchema=z.object({jobId:z.string().min(1).max(150),businessMapHash:digest,panelHash:digest,answerSetHash:digest,aspect:z.enum(aspects)}).strict()
export type AspectApplicabilityContext=z.infer<typeof contextSchema>
const applicabilitySchema=z.object({version:z.literal("aspect-applicability-v1"),context:contextSchema,scope:scopeSchema,reviewRecordHash:digest,reviewedAt:at}).strict()
const thresholdsSchema=z.object({minHeldoutCases:count.refine(value=>value>0),minClassSupport:count.refine(value=>value>0),minPrecision:positiveRatio,minRecall:positiveRatio,minMacroF1:positiveRatio,maxHumanAbstentionRate:ratio,maxModelUnknownRate:ratio}).strict()
const protocolSchema=z.object({version:z.literal("aspect-validation-protocol-v1"),rulesVersion:z.string(),publicationPolicyVersion:z.literal(ASPECT_PUBLICATION_POLICY_VERSION),scope:scopeSchema,registeredAt:at,thresholds:thresholdsSchema}).strict()
const confusionSchema=z.array(z.object({expected:z.enum(labels),cells:z.array(z.object({actual:z.enum(labels),count}).strict()).length(labels.length)}).strict()).length(labels.length)
const evaluationSchema=z.object({version:z.literal("aspect-admission-evaluation-v1"),rulesVersion:z.string(),publicationPolicyVersion:z.literal(ASPECT_PUBLICATION_POLICY_VERSION),scope:scopeSchema,corpusHash:digest,firstLabelsHash:digest,secondLabelsHash:digest,annotationSource:z.literal("human_independent"),leakageChecked:z.literal(true),heldoutCases:count.refine(value=>value>0),annotatedHeldout:count,humanAbstentions:count,confusion:confusionSchema}).strict()
const artifactSchema=z.object({version:z.literal(ASPECT_ADMISSION_VERSION),rulesVersion:z.string(),publicationPolicyVersion:z.literal(ASPECT_PUBLICATION_POLICY_VERSION),scope:scopeSchema,protocolHash:digest,frozen:z.object({corpusHash:digest,firstLabelsHash:digest,secondLabelsHash:digest,evaluationHash:digest}).strict(),corpusCollectedAt:at,corpusFrozenAt:at,holdoutOpenedAt:at,labelsSealedAt:at,evaluatedAt:at,validUntil:at,evaluation:evaluationSchema,review:z.object({firstAnnotatorId:id,secondAnnotatorId:id,ruleAuthorId:id,reviewerId:id,reviewedAt:at,recordHash:digest,realDataVerified:z.literal(true),privacyReviewed:z.literal(true),independenceVerified:z.literal(true),perAspectEvaluationVerified:z.literal(true),publicationPolicyReviewed:z.literal(true),holdoutIsolationReviewed:z.literal(true)}).strict()}).strict()
const canonical=(value:unknown):string=>value===undefined?"null":value===null||typeof value!=="object"?JSON.stringify(value):Array.isArray(value)?`[${value.map(canonical).join(",")}]`:`{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>`${JSON.stringify(key)}:${canonical(v)}`).join(",")}}`
export const aspectAdmissionArtifactHash=(value:unknown)=>createHash("sha256").update(canonical(value)).digest("hex")
type ClassMetric={label:typeof labels[number];support:number;predicted:number;truePositive:number;precision:number|null;recall:number|null;f1:number}
export interface AspectAdmissionDecision {version:typeof ASPECT_ADMISSION_VERSION;rulesVersion:string;publicationPolicyVersion:typeof ASPECT_PUBLICATION_POLICY_VERSION;status:"pending"|"admitted";scope:AspectAdmissionScope|null;artifactHash:string|null;protocolHash:string|null;reasons:string[];quality:{classes:ClassMetric[];macroF1:number;modelUnknownRate:number;humanAbstentionRate:number}|null}
const pending=(reason:string,scope:AspectAdmissionScope|null=null):AspectAdmissionDecision=>({version:ASPECT_ADMISSION_VERSION,rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,status:"pending",scope,artifactHash:null,protocolHash:null,reasons:[reason],quality:null})

/** Offline verifier. Its caller-owned trust lists cannot authorize production publication. */
export function assessAspectAdmission(raw:unknown,trust:{protocols:readonly unknown[];artifactDigests:readonly string[]},rawScope:unknown,now=new Date()):AspectAdmissionDecision{
 const parsedScope=scopeSchema.safeParse(rawScope)
 if(!parsedScope.success)return pending("aspect-scope-unverified")
 const scope=parsedScope.data,parsed=artifactSchema.safeParse(raw)
 if(!parsed.success)return pending("invalid-aspect-admission-contract",scope)
 const artifact=parsed.data,artifactHash=aspectAdmissionArtifactHash(artifact)
 if(!trust.artifactDigests.includes(artifactHash))return pending("artifact-not-code-owned-reviewed",scope)
 if(artifact.rulesVersion!==ASPECT_SENTIMENT_VERSION||artifact.evaluation.rulesVersion!==ASPECT_SENTIMENT_VERSION)return pending("aspect-rules-version-mismatch",scope)
 if(canonical(scope)!==canonical(artifact.scope)||canonical(scope)!==canonical(artifact.evaluation.scope))return pending("aspect-evaluation-scope-mismatch",scope)
 const protocol=trust.protocols.map(raw=>protocolSchema.safeParse(raw)).find(result=>result.success&&aspectAdmissionArtifactHash(result.data)===artifact.protocolHash)
 if(!protocol?.success)return pending("aspect-protocol-not-code-owned-preregistered",scope)
 const p=protocol.data,e=artifact.evaluation,f=artifact.frozen,r=artifact.review
 if(p.rulesVersion!==ASPECT_SENTIMENT_VERSION||canonical(p.scope)!==canonical(scope))return pending("aspect-protocol-scope-or-version-mismatch",scope)
 if(f.corpusHash!==e.corpusHash||f.firstLabelsHash!==e.firstLabelsHash||f.secondLabelsHash!==e.secondLabelsHash||f.firstLabelsHash===f.secondLabelsHash||f.evaluationHash!==aspectAdmissionArtifactHash(e))return pending("frozen-aspect-evidence-mismatch",scope)
 if(new Set([r.firstAnnotatorId,r.secondAnnotatorId,r.ruleAuthorId,r.reviewerId]).size!==4)return pending("independent-aspect-review-unverified",scope)
 // Existing collected data can qualify only if heldout access follows the
 // preregistered freeze; isolation is process-reviewed, never inferred from age.
 const times=[p.registeredAt,artifact.corpusFrozenAt,artifact.holdoutOpenedAt,artifact.labelsSealedAt,artifact.evaluatedAt,r.reviewedAt,artifact.validUntil].map(Date.parse)
 if(!Number.isFinite(now.getTime())||Date.parse(artifact.corpusCollectedAt)>Date.parse(artifact.corpusFrozenAt)||times.some((time,index)=>index>0&&time<=times[index-1])||now.getTime()<times[5]||now.getTime()>=times[6])return pending("aspect-preregistration-chronology-or-validity-failed",scope)
 const scored=e.annotatedHeldout-e.humanAbstentions
 if(e.annotatedHeldout!==e.heldoutCases||scored<=0||new Set(e.confusion.map(row=>row.expected)).size!==labels.length||e.confusion.some(row=>new Set(row.cells.map(cell=>cell.actual)).size!==labels.length)||e.confusion.reduce((total,row)=>total+row.cells.reduce((sum,cell)=>sum+cell.count,0),0)!==scored)return pending("incomplete-or-inconsistent-aspect-heldout",scope)
 // All metrics are derived from the exact integer confusion matrix. There is no
 // caller-supplied precision, accuracy, macroF1 or public sentiment value to trust.
 const classes=labels.map(label=>{
  const row=e.confusion.find(row=>row.expected===label)!,support=row.cells.reduce((sum,cell)=>sum+cell.count,0),predicted=e.confusion.reduce((sum,row)=>sum+row.cells.find(cell=>cell.actual===label)!.count,0),truePositive=row.cells.find(cell=>cell.actual===label)!.count
  const precision=predicted?truePositive/predicted:null,recall=support?truePositive/support:null
  return{label,support,predicted,truePositive,precision,recall,f1:precision!==null&&recall!==null&&precision+recall>0?2*precision*recall/(precision+recall):0}
 })
 const quality={classes,macroF1:classes.reduce((sum,row)=>sum+row.f1,0)/labels.length,modelUnknownRate:classes.find(row=>row.label==="unknown")!.predicted/scored,humanAbstentionRate:e.humanAbstentions/e.heldoutCases},t=p.thresholds
 if(e.heldoutCases<t.minHeldoutCases||quality.humanAbstentionRate>t.maxHumanAbstentionRate||quality.modelUnknownRate>t.maxModelUnknownRate||quality.macroF1<t.minMacroF1||classes.some(row=>row.support<t.minClassSupport||row.precision===null||row.recall===null||row.precision<t.minPrecision||row.recall<t.minRecall))return pending("preregistered-aspect-quality-thresholds-not-met",scope)
 return{version:ASPECT_ADMISSION_VERSION,rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,status:"admitted",scope,artifactHash,protocolHash:artifact.protocolHash,reasons:[],quality}
}

// Deliberately empty until real protocols/artifacts/applicability are reviewed.
// No environment variable, DB snapshot, request body or caller can insert trust.
const REVIEWED_PROTOCOLS:readonly unknown[]=Object.freeze([])
const REVIEWED_ARTIFACTS:readonly {artifact:unknown;digest:string}[]=Object.freeze([])
const REVIEWED_APPLICABILITY:readonly unknown[]=Object.freeze([])
export function selectAspectApplicability(rawContext:unknown,records:readonly unknown[],now=new Date()):AspectAdmissionScope|null{
 const context=contextSchema.safeParse(rawContext)
 if(!context.success||!Number.isFinite(now.getTime()))return null
 const matches=records.map(raw=>applicabilitySchema.safeParse(raw)).filter(result=>result.success&&result.data.scope.aspect===result.data.context.aspect&&Date.parse(result.data.reviewedAt)<=now.getTime()&&canonical(result.data.context)===canonical(context.data))
 return matches.length===1&&matches[0].success?matches[0].data.scope:null
}
export function trustedAspectApplicability(rawContext:unknown){return selectAspectApplicability(rawContext,REVIEWED_APPLICABILITY)}
export function trustedAspectAdmission(rawScope?:unknown):AspectAdmissionDecision{
 const parsed=scopeSchema.safeParse(rawScope)
 if(!parsed.success)return pending("aspect-scope-unverified")
 for(const candidate of REVIEWED_ARTIFACTS){const decision=assessAspectAdmission(candidate.artifact,{protocols:REVIEWED_PROTOCOLS,artifactDigests:[candidate.digest]},parsed.data);if(decision.status==="admitted")return decision}
 return pending("independent-aspect-review-not-completed",parsed.data)
}
/** Test/review utility only; production registry is never supplied by a caller. */
export function aspectAdmissionPolicyHashForReview(registry:{protocols:readonly unknown[];artifacts:readonly {artifact:unknown;digest:string}[];applicability:readonly unknown[]},now=new Date()){
 const decisions=registry.artifacts.map(candidate=>{const parsed=artifactSchema.safeParse(candidate.artifact);return assessAspectAdmission(candidate.artifact,{protocols:registry.protocols,artifactDigests:[candidate.digest]},parsed.success?parsed.data.scope:null,now)})
 const applicabilityActive=registry.applicability.map(raw=>{const parsed=applicabilitySchema.safeParse(raw);return parsed.success&&parsed.data.scope.aspect===parsed.data.context.aspect&&Number.isFinite(now.getTime())&&Date.parse(parsed.data.reviewedAt)<=now.getTime()})
 return aspectAdmissionArtifactHash({version:ASPECT_ADMISSION_VERSION,rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,...registry,decisions,applicabilityActive})
}
export function aspectAdmissionPolicyHash(now=new Date()){return aspectAdmissionPolicyHashForReview({protocols:REVIEWED_PROTOCOLS,artifacts:REVIEWED_ARTIFACTS,applicability:REVIEWED_APPLICABILITY},now)}
