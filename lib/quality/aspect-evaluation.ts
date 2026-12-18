import { createHash } from "node:crypto"
import { z } from "zod"
import { extractAspectSentiment, ASPECT_SENTIMENT_VERSION, ASPECT_PUBLICATION_POLICY_VERSION, aspectAnswerState, type Aspect } from "../analysis/aspect-sentiment"
import { literalMention } from "../analysis/entity-visibility"

const digest=z.string().regex(/^[a-f0-9]{64}$/)
const aspects=["delivery","support","price","reliability"] as const
const states=["target_absent","not_expressed","positive","negative","conflicting","unknown"] as const
const hash=(value:string)=>createHash("sha256").update(value).digest("hex")
const canonical=(value:unknown):string=>Array.isArray(value)?`[${value.map(canonical).join(",")}]`:value&&typeof value==="object"?`{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>`${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`:JSON.stringify(value)
const groups=["jobGroup","questionGroup","domainGroup","textGroup"] as const
const itemSchema=z.object({id:z.string().min(1).max(150),entityId:z.string().min(1).max(150),text:z.string().min(1).max(100000),responseHash:digest,names:z.array(z.string().trim().min(1).max(300)).min(1).max(30),otherEntityNames:z.array(z.string().trim().min(1).max(300)).max(100),jobGroup:digest,questionGroup:digest,domainGroup:digest,textGroup:digest,split:z.enum(["dev","heldout"]),privacyReviewed:z.literal(true)}).strict()
export const aspectCorpusSchema=z.object({version:z.literal("aspect-human-corpus-v1"),items:z.array(itemSchema).min(1).max(10000)}).strict()
const span=z.object({start:z.number().int().nonnegative(),end:z.number().int().positive(),quote:z.string().min(1).max(100000)}).strict()
const evidence=z.object({polarity:z.enum(["positive","negative","unknown"]),span,targetSpan:span,aspectSpan:span.nullable(),evaluationSpan:span.nullable()}).strict()
export const aspectAnnotationSchema=z.object({version:z.literal("aspect-human-labels-v1"),source:z.literal("human_independent"),annotatorId:z.string().regex(/^[a-zA-Z0-9_-]{2,80}$/),humanAttestation:z.literal(true),labels:z.array(z.object({id:z.string().min(1).max(150),entityId:z.string().min(1).max(150),responseHash:digest,targetHash:digest,aspect:z.enum(aspects),label:z.enum([...states,"abstain"]),evidence:z.array(evidence).max(100)}).strict()).max(40000)}).strict()
type Item=z.infer<typeof itemSchema>
const key=(id:string,aspect:Aspect)=>JSON.stringify([id,aspect])
export const aspectTargetHash=(item:Pick<Item,"entityId"|"names"|"otherEntityNames">)=>hash(canonical({entityId:item.entityId,names:item.names,otherEntityNames:item.otherEntityNames}))

function intake(rawCorpus:unknown,rawLabels:unknown){
 const corpus=aspectCorpusSchema.parse(rawCorpus),annotations=aspectAnnotationSchema.parse(rawLabels)
 const lookup=new Map(corpus.items.map(item=>[item.id,item]))
 if(lookup.size!==corpus.items.length)throw Error("Duplicate aspect corpus ID")
 for(const item of corpus.items){
  if(item.responseHash!==hash(item.text))throw Error("Aspect corpus text hash mismatch")
  if(new Set(item.names.map(name=>name.toLowerCase())).size!==item.names.length||item.names.some(name=>item.otherEntityNames.some(other=>other.toLowerCase()===name.toLowerCase())))throw Error("Ambiguous aspect target aliases")
 }
 for(const field of [...groups,"responseHash"] as const){
  const splits=new Map<string,string>()
  for(const item of corpus.items){if(splits.has(item[field])&&splits.get(item[field])!==item.split)throw Error(`Aspect split leakage: ${field}`);splits.set(item[field],item.split)}
 }
 if(!corpus.items.some(item=>item.split==="dev")||!corpus.items.some(item=>item.split==="heldout"))throw Error("Aspect dev and heldout groups required")
 const labelKeys=new Set<string>()
 for(const label of annotations.labels){
  const identity=key(label.id,label.aspect)
  if(labelKeys.has(identity))throw Error("Duplicate aspect annotation")
  labelKeys.add(identity)
  const item=lookup.get(label.id)
  if(!item||item.entityId!==label.entityId||item.responseHash!==label.responseHash||aspectTargetHash(item)!==label.targetHash)throw Error("Foreign or stale aspect annotation")
  const targetPresent=item.names.some(name=>literalMention(item.text,name)>=0)
  if(label.label==="target_absent"&&targetPresent||label.label==="not_expressed"&&!targetPresent)throw Error("Aspect target availability contradicts annotation")
  const supported=["positive","negative","conflicting","unknown"].includes(label.label)
  if(supported!==Boolean(label.evidence.length))throw Error("Aspect label evidence availability mismatch")
  const exact=(value:z.infer<typeof span>)=>{
   if(value.start>=value.end||value.end>item.text.length||item.text.slice(value.start,value.end)!==value.quote)throw Error("Aspect evidence span mismatch")
   // UTF-16 offsets may not cut a surrogate pair in half.
   for(const at of [value.start,value.end])if(at>0&&at<item.text.length&&/[\uD800-\uDBFF]/.test(item.text[at-1])&&/[\uDC00-\uDFFF]/.test(item.text[at]))throw Error("Aspect evidence splits Unicode character")
  }
  for(const e of label.evidence){
   exact(e.span);exact(e.targetSpan)
   if(!item.names.some(name=>name.length===e.targetSpan.quote.length&&literalMention(e.targetSpan.quote,name)===0))throw Error("Aspect evidence target binding mismatch")
   for(const part of [e.targetSpan,e.aspectSpan,e.evaluationSpan])if(part){exact(part);if(part.start<e.span.start||part.end>e.span.end)throw Error("Aspect evidence is outside its clause")}
   if(label.label==="unknown"){if(e.polarity!=="unknown")throw Error("Unknown aspect evidence must abstain from polarity")}
   else if(!e.aspectSpan||!e.evaluationSpan||e.polarity==="unknown"||label.label!=="conflicting"&&e.polarity!==label.label)throw Error("Aspect polarity binding mismatch")
  }
  if(label.label==="conflicting"&&(!label.evidence.some(e=>e.polarity==="positive")||!label.evidence.some(e=>e.polarity==="negative")))throw Error("Conflicting aspect requires both polarities")
 }
 return{corpus,annotations,lookup}
}
const confusion=(rows:{expected:string;actual:string}[])=>states.map(expected=>({expected,cells:states.map(actual=>({actual,count:rows.filter(row=>row.expected===expected&&row.actual===actual).length}))}))

/** Offline measurement only: neither human attestations nor high scores grant publication. */
export function evaluateHumanAspects(rawCorpus:unknown,rawLabels:unknown){
 const {corpus,annotations,lookup}=intake(rawCorpus,rawLabels)
 const heldout=corpus.items.filter(item=>item.split==="heldout")
 const selected=annotations.labels.filter(label=>lookup.get(label.id)!.split==="heldout")
 const predictions=new Map<string,ReturnType<typeof extractAspectSentiment>>()
 const scored=selected.filter(label=>label.label!=="abstain").map(label=>{
  const item=lookup.get(label.id)!
  if(!predictions.has(item.id))predictions.set(item.id,extractAspectSentiment(item.text,item.names,item.otherEntityNames))
  return{label,actual:aspectAnswerState(predictions.get(item.id)!,label.aspect)}
 })
 const classes=states.map(state=>{
  const support=scored.filter(row=>row.label.label===state).length,predicted=scored.filter(row=>row.actual===state).length,tp=scored.filter(row=>row.actual===state&&row.label.label===state).length
  return{label:state,support,predicted,truePositive:tp,precision:predicted?tp/predicted:null,recall:support?tp/support:null}
 })
 return{version:"aspect-human-evaluation-v1",rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,corpusHash:hash(canonical(corpus)),labelsHash:hash(canonical(annotations)),annotatorId:annotations.annotatorId,heldoutCases:heldout.length,plannedAspectDecisions:heldout.length*aspects.length,annotatedAspectDecisions:selected.length,missingAspectDecisions:heldout.length*aspects.length-selected.length,humanAbstentions:selected.filter(label=>label.label==="abstain").length,scoredAspectDecisions:scored.length,modelUnknown:scored.filter(row=>row.actual==="unknown").length,classes,confusion:confusion(scored.map(row=>({expected:row.label.label,actual:row.actual}))),byAspect:aspects.map(aspect=>{const rows=scored.filter(row=>row.label.aspect===aspect);return{aspect,scored:rows.length,correct:rows.filter(row=>row.label.label===row.actual).length,accuracy:rows.length?rows.filter(row=>row.label.label===row.actual).length/rows.length:null}}),gatePassed:false,publicMetric:null,admission:"Offline diagnostics only; independent process review, preregistered aspect-specific thresholds and trusted publication admission remain required"}
}

/** Disagreements remain unresolved; this function never selects a human label automatically. */
export function compareHumanAspectAnnotations(rawCorpus:unknown,rawFirst:unknown,rawSecond:unknown){
 const {corpus,annotations:first}=intake(rawCorpus,rawFirst)
 const {annotations:second}=intake(corpus,rawSecond)
 if(first.annotatorId===second.annotatorId)throw Error("Distinct independent aspect annotator IDs required")
 const a=new Map(first.labels.map(label=>[key(label.id,label.aspect),label])),b=new Map(second.labels.map(label=>[key(label.id,label.aspect),label]))
 const planned=corpus.items.filter(item=>item.split==="heldout").flatMap(item=>aspects.map(aspect=>({id:item.id,responseHash:item.responseHash,aspect})))
 const pairs=planned.flatMap(item=>{const left=a.get(key(item.id,item.aspect)),right=b.get(key(item.id,item.aspect));return left&&right?[{...item,left,right}]:[]})
 const scored=pairs.filter(row=>row.left.label!=="abstain"&&row.right.label!=="abstain")
 const agreed=scored.filter(row=>row.left.label===row.right.label).length,observed=scored.length?agreed/scored.length:null
 const expected=scored.length?states.reduce((sum,state)=>sum+scored.filter(row=>row.left.label===state).length/scored.length*(scored.filter(row=>row.right.label===state).length/scored.length),0):null
 return{version:"aspect-human-agreement-v1",publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,corpusHash:hash(canonical(corpus)),annotators:[first.annotatorId,second.annotatorId],plannedAspectDecisions:planned.length,pairedAspectDecisions:pairs.length,missingEither:planned.length-pairs.length,pairedAbstentions:pairs.length-scored.length,scoredPairs:scored.length,labelAgreements:agreed,labelAgreement:observed,cohenKappa:observed!==null&&expected!==null&&expected<1?(observed-expected)/(1-expected):null,confusion:confusion(scored.map(row=>({expected:row.left.label,actual:row.right.label}))),disagreements:pairs.filter(row=>row.left.label!==row.right.label).map(row=>({id:row.id,responseHash:row.responseHash,aspect:row.aspect,first:row.left.label,second:row.right.label})),gatePassed:false,publicMetric:null,admission:"Agreement is not accuracy; no automatic adjudication or publication admission"}
}
