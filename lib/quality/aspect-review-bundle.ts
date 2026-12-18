import {z} from "zod"
import {ASPECT_SENTIMENT_VERSION,ASPECT_PUBLICATION_POLICY_VERSION,aspectAnswerState,extractAspectSentiment} from "../analysis/aspect-sentiment"
import {aspectAnnotationSchema,aspectCorpusSchema,evaluateHumanAspects} from "./aspect-evaluation"
import {aspectAdmissionArtifactHash as hash} from "./aspect-admission"

const digest=z.string().regex(/^[a-f0-9]{64}$/),at=z.string().datetime({offset:true}),id=z.string().regex(/^[A-Za-z0-9_-]{2,100}$/)
const aspects=["delivery","support","price","reliability"] as const
const states=["target_absent","not_expressed","positive","negative","conflicting","unknown"] as const
const scope=z.object({language:z.enum(["ru","en"]),businessProfile:z.enum(["local-service","retailer","b2b-product"]),aspect:z.enum(aspects)}).strict()
const ratio=z.number().finite().min(0).max(1),positive=z.number().int().positive().max(10000000),positiveRatio=ratio.refine(value=>value>0)
const protocol=z.object({version:z.literal("aspect-validation-protocol-v1"),rulesVersion:z.literal(ASPECT_SENTIMENT_VERSION),publicationPolicyVersion:z.literal(ASPECT_PUBLICATION_POLICY_VERSION),scope,registeredAt:at,thresholds:z.object({minHeldoutCases:positive,minClassSupport:positive,minPrecision:positiveRatio,minRecall:positiveRatio,minMacroF1:positiveRatio,maxHumanAbstentionRate:ratio,maxModelUnknownRate:ratio}).strict()}).strict()
const planSchema=z.object({version:z.literal("aspect-review-plan-v1"),protocol,protocolHash:digest,frozen:z.object({corpusHash:digest,firstLabelsHash:digest,secondLabelsHash:digest}).strict(),ruleAuthorId:id,corpusCollectedAt:at,corpusFrozenAt:at,holdoutOpenedAt:at,labelsSealedAt:at,evaluatedAt:at,validUntil:at}).strict()
const adjudicatedLabel=aspectAnnotationSchema.shape.labels.element.extend({rationale:z.string().trim().min(1).max(2000)}).strict()
const adjudicationSchema=z.object({version:z.literal("aspect-human-adjudication-v1"),adjudicatorId:id,humanAttestation:z.literal(true),reviewedAt:at,scope,corpusHash:digest,firstLabelsHash:digest,secondLabelsHash:digest,decisions:z.array(adjudicatedLabel).min(1).max(10000)}).strict()

/** Deterministic offline materialization only. No review attestation or trust is synthesized. */
export function buildAspectReviewBundle(rawCorpus:unknown,rawFirst:unknown,rawSecond:unknown,rawPlan:unknown,rawAdjudication?:unknown,now=new Date()){
 const corpus=aspectCorpusSchema.parse(rawCorpus),first=aspectAnnotationSchema.parse(rawFirst),second=aspectAnnotationSchema.parse(rawSecond),plan=planSchema.parse(rawPlan)
 // Reuse full intake: exact spans/targets, stale labels, aliases, split leakage,
 // complete source identities and dev/heldout separation, without duplicating it.
 const firstDiagnostic=evaluateHumanAspects(corpus,first),secondDiagnostic=evaluateHumanAspects(corpus,second)
 if(first.annotatorId===second.annotatorId||[first.annotatorId,second.annotatorId].includes(plan.ruleAuthorId))throw Error("Independent annotators and rule author required")
 if(hash(plan.protocol)!==plan.protocolHash||hash(corpus)!==plan.frozen.corpusHash||hash(first)!==plan.frozen.firstLabelsHash||hash(second)!==plan.frozen.secondLabelsHash||plan.frozen.firstLabelsHash===plan.frozen.secondLabelsHash)throw Error("Frozen aspect review inputs changed")
 const times=[plan.protocol.registeredAt,plan.corpusFrozenAt,plan.holdoutOpenedAt,plan.labelsSealedAt,plan.evaluatedAt,plan.validUntil].map(Date.parse)
 if(!Number.isFinite(now.getTime())||Date.parse(plan.corpusCollectedAt)>times[1]||times.some((value,index)=>index>0&&value<=times[index-1])||times[4]>now.getTime()||times[5]<=now.getTime())throw Error("Aspect review chronology or validity failed")
 const aspect=plan.protocol.scope.aspect,heldout=corpus.items.filter(item=>item.split==="heldout"),heldoutLookup=new Map(heldout.map(item=>[item.id,item]))
 const selected=(annotations:typeof first)=>new Map(annotations.labels.filter(label=>label.aspect===aspect&&heldoutLookup.has(label.id)).map(label=>[label.id,label]))
 const a=selected(first),b=selected(second)
 if(a.size!==heldout.length||b.size!==heldout.length)throw Error("Every heldout case requires two independent labels for the selected aspect")
 const disagreements=heldout.filter(item=>a.get(item.id)!.label!==b.get(item.id)!.label),disagreementIds=new Set(disagreements.map(item=>item.id))
 const adjudicated=new Map<string,z.infer<typeof adjudicatedLabel>>()
 let adjudicationRecord:null|{hash:string;adjudicatorId:string;reviewedAt:string}=null
 if(disagreements.length){
  const decision=adjudicationSchema.parse(rawAdjudication)
  if(hash(decision.scope)!==hash(plan.protocol.scope)||decision.corpusHash!==plan.frozen.corpusHash||decision.firstLabelsHash!==plan.frozen.firstLabelsHash||decision.secondLabelsHash!==plan.frozen.secondLabelsHash)throw Error("Adjudication does not bind the frozen scope and labels")
  if([first.annotatorId,second.annotatorId,plan.ruleAuthorId].includes(decision.adjudicatorId))throw Error("Independent human adjudicator required")
  const reviewedAt=Date.parse(decision.reviewedAt)
  if(reviewedAt<=Date.parse(plan.labelsSealedAt)||reviewedAt>=Date.parse(plan.evaluatedAt))throw Error("Adjudication must follow sealed labels and precede evaluation")
  if(decision.decisions.length!==disagreements.length||new Set(decision.decisions.map(label=>label.id)).size!==decision.decisions.length||decision.decisions.some(label=>label.aspect!==aspect||!disagreementIds.has(label.id)))throw Error("Exactly the disagreeing scoped cases require adjudication")
  // Validate the third human's evidence with the same strict evaluator intake.
  evaluateHumanAspects(corpus,{version:"aspect-human-labels-v1",source:"human_independent",annotatorId:decision.adjudicatorId,humanAttestation:true,labels:decision.decisions.map(({rationale,...label})=>{void rationale;return label})})
  for(const label of decision.decisions)adjudicated.set(label.id,label)
  adjudicationRecord={hash:hash(decision),adjudicatorId:decision.adjudicatorId,reviewedAt:decision.reviewedAt}
 }else if(rawAdjudication!==undefined)throw Error("No adjudication is required; unrelated decisions are rejected")
 const resolutions=heldout.map(item=>({id:item.id,responseHash:item.responseHash,aspect,label:adjudicated.get(item.id)?.label??a.get(item.id)!.label,resolution:adjudicated.has(item.id)?"human-adjudicated" as const:"independent-agreement" as const}))
 const scored=resolutions.filter(row=>row.label!=="abstain").map(row=>{
  const item=heldoutLookup.get(row.id)!
  return{expected:row.label,actual:aspectAnswerState(extractAspectSentiment(item.text,item.names,item.otherEntityNames),aspect)}
 })
 if(!scored.length)throw Error("No scored heldout cases after explicit human abstentions")
 const evaluation={version:"aspect-admission-evaluation-v1" as const,rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,scope:plan.protocol.scope,...plan.frozen,annotationSource:"human_independent" as const,leakageChecked:true as const,heldoutCases:heldout.length,annotatedHeldout:resolutions.length,humanAbstentions:resolutions.length-scored.length,confusion:states.map(expected=>({expected,cells:states.map(actual=>({actual,count:scored.filter(row=>row.expected===expected&&row.actual===actual).length}))}))}
 const frozen={...plan.frozen,evaluationHash:hash(evaluation)}
 const artifactProposal={version:"aspect-admission-v1" as const,rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,scope:plan.protocol.scope,protocolHash:plan.protocolHash,frozen,corpusCollectedAt:plan.corpusCollectedAt,corpusFrozenAt:plan.corpusFrozenAt,holdoutOpenedAt:plan.holdoutOpenedAt,labelsSealedAt:plan.labelsSealedAt,evaluatedAt:plan.evaluatedAt,validUntil:plan.validUntil,evaluation,review:null}
 return {version:"aspect-review-bundle-v1" as const,reviewRequired:true as const,gatePassed:false as const,publicMetric:null,protocol:plan.protocol,protocolHash:plan.protocolHash,frozen,identities:{firstAnnotatorId:first.annotatorId,secondAnnotatorId:second.annotatorId,ruleAuthorId:plan.ruleAuthorId},chronology:{corpusCollectedAt:plan.corpusCollectedAt,corpusFrozenAt:plan.corpusFrozenAt,holdoutOpenedAt:plan.holdoutOpenedAt,labelsSealedAt:plan.labelsSealedAt,evaluatedAt:plan.evaluatedAt,validUntil:plan.validUntil},coverage:{heldoutCases:heldout.length,pairedLabels:heldout.length,agreed:heldout.length-disagreements.length,adjudicated:disagreements.length,scored:scored.length,humanAbstentions:resolutions.length-scored.length},adjudication:adjudicationRecord,resolutions,evaluation,artifactProposal,diagnosticHashes:{first:hash(firstDiagnostic),second:hash(secondDiagnostic)},limitations:["Offline materialization; protocol preregistration, privacy, origin, holdout isolation and human independence still require process review","No review is signed, no production registry is changed and no publication is admitted","Class agreement can use different valid evidence spans; only label disagreement is adjudicated, never automatically resolved"]}
}
