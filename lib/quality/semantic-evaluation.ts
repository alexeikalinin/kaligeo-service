import { createHash, createHmac } from "node:crypto"
import { z } from "zod"
import { classifyRecommendation } from "../analysis/recommendation-evidence"
const hash=(text:string)=>createHash("sha256").update(text).digest("hex")
const labels=["absent","recommended","not_recommended","mentioned","unknown"] as const
const groupKeys=["jobGroup","questionGroup","domainGroup","textGroup"] as const
const itemSchema=z.object({id:z.string().min(1),text:z.string().min(1).max(100000),names:z.array(z.string().trim().min(1)).min(1).max(30),responseHash:z.string().regex(/^[a-f0-9]{64}$/),jobGroup:z.string().regex(/^[a-f0-9]{64}$/),questionGroup:z.string().regex(/^[a-f0-9]{64}$/),domainGroup:z.string().regex(/^[a-f0-9]{64}$/),textGroup:z.string().regex(/^[a-f0-9]{64}$/),split:z.enum(["dev","heldout"]),privacyReviewed:z.literal(true)}).strict()
export const corpusSchema=z.object({version:z.literal("semantic-human-corpus-v1"),items:z.array(itemSchema).min(1).max(10000)}).strict()
export type SemanticCorpus=z.infer<typeof corpusSchema>
const spanSchema=z.object({start:z.number().int().nonnegative(),end:z.number().int().positive(),quote:z.string().min(1)}).strict()
export const annotationSchema=z.object({version:z.literal("semantic-human-labels-v1"),source:z.literal("human_independent"),annotatorId:z.string().regex(/^[a-zA-Z0-9_-]{2,80}$/),humanAttestation:z.literal(true),labels:z.array(z.object({id:z.string(),responseHash:z.string(),label:z.enum([...labels,"abstain"]),rank:z.number().int().positive().max(99).nullable(),evidence:spanSchema.nullable()}).strict()).min(1)}).strict()
/** Pure local export. No DB/network access; explicit privacy review is still required. */
export function exportSemanticCorpus(raw:unknown,salt:string):SemanticCorpus {
 if(salt.length<32)throw Error("Private export salt must contain at least 32 characters")
 const source=z.array(z.object({jobId:z.string().min(1),domain:z.string().min(1),question:z.string().min(1),response:z.string().min(1).max(100000),names:z.array(z.string().min(1).max(300)).min(1).max(30),privacyReviewed:z.literal(true)}).strict()).min(1).max(10000).parse(raw)
 const redact=(text:string)=>text.replace(/https?:\/\/[^\s<>"']+/gi,"[URL]").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,"[EMAIL]").replace(/(?:\+\d[\d ()-]{7,}\d)/g,"[PHONE]")
 const key=(value:string)=>createHmac("sha256",salt).update(value).digest("hex")
 const items=source.map(row=>{const text=redact(row.response),names=row.names.map(redact);if(names.some(name=>name.includes("[")))throw Error("Sensitive target name: exclude this case")
  return{id:key(JSON.stringify([row.jobId,row.question,text,names])),text,names,responseHash:hash(text),jobGroup:key(`job:${row.jobId}`),questionGroup:key(`question:${redact(row.question).toLowerCase().replace(/\s+/g," ").trim()}`),domainGroup:key(`domain:${new URL(row.domain.includes("://")?row.domain:`https://${row.domain}`).hostname.toLowerCase().replace(/^www\./,"")}`),textGroup:key(`text:${text}`),split:"dev" as "dev"|"heldout",privacyReviewed:true as const}})
 if(new Set(items.map(item=>item.id)).size!==items.length)throw Error("Duplicate export case")
 // Connected components prevent transitive leakage, not just duplicate row IDs.
 const parent=items.map((_,index)=>index)
 const find=(index:number):number=>parent[index]===index?index:parent[index]=find(parent[index])
 for(const groupKey of groupKeys){const seen=new Map<string,number>();items.forEach((item,index)=>{const previous=seen.get(item[groupKey]);if(previous!==undefined)parent[find(index)]=find(previous);else seen.set(item[groupKey],index)})}
 const components=new Map<number,number[]>()
 items.forEach((_,index)=>{const root=find(index);components.set(root,[...(components.get(root)??[]),index])})
 for(const indexes of components.values()){const signature=hash(indexes.map(index=>items[index].id).sort().join("|"));const split=parseInt(signature.slice(0,8),16)%5===0?"heldout":"dev";for(const index of indexes)items[index].split=split}
 return corpusSchema.parse({version:"semantic-human-corpus-v1",items})
}
export function evaluateHumanRecommendations(rawCorpus:unknown,rawAnnotations:unknown){
 const corpus=corpusSchema.parse(rawCorpus),annotations=annotationSchema.parse(rawAnnotations)
 if(new Set(corpus.items.map(item=>item.id)).size!==corpus.items.length||new Set(annotations.labels.map(item=>item.id)).size!==annotations.labels.length)throw Error("Duplicate case/annotation IDs")
 for(const item of corpus.items)if(item.responseHash!==hash(item.text))throw Error("Corpus text hash mismatch")
 for(const key of [...groupKeys,"responseHash"] as const){const seen=new Map<string,string>();for(const item of corpus.items){if(seen.has(item[key])&&seen.get(item[key])!==item.split)throw Error(`Split leakage: ${key}`);seen.set(item[key],item.split)}}
 const lookup=new Map(corpus.items.map(item=>[item.id,item]))
 for(const label of annotations.labels){const item=lookup.get(label.id);if(!item||item.responseHash!==label.responseHash)throw Error("Foreign or stale annotation")
  if(label.evidence&&(item.text.slice(label.evidence.start,label.evidence.end)!==label.evidence.quote||label.evidence.end>item.text.length))throw Error("Evidence span mismatch")
  if(!["absent","abstain"].includes(label.label)&&!label.evidence)throw Error("Evidence required")
  if(["absent","abstain","unknown","not_recommended"].includes(label.label)&&label.rank!==null)throw Error("Rank unsupported by label")
 }
 const heldout=corpus.items.filter(item=>item.split==="heldout"),dev=corpus.items.filter(item=>item.split==="dev")
 if(!heldout.length||!dev.length)throw Error("Both dev and heldout independent groups are required")
 const selected=annotations.labels.filter(label=>lookup.get(label.id)!.split==="heldout")
 const scored=selected.filter(label=>label.label!=="abstain").map(label=>({label,prediction:classifyRecommendation(lookup.get(label.id)!.text,lookup.get(label.id)!.names)}))
 const classes=labels.map(label=>{const support=scored.filter(row=>row.label.label===label).length,predicted=scored.filter(row=>row.prediction.label===label).length,tp=scored.filter(row=>row.label.label===label&&row.prediction.label===label).length;return{label,support,predicted,precision:predicted?tp/predicted:null,recall:support?tp/support:null}})
 const ranked=scored.filter(row=>row.label.rank!==null)
 return{version:"semantic-human-evaluation-v1",classes,heldoutCases:heldout.length,annotatedHeldout:selected.length,unannotatedHeldout:heldout.length-selected.length,humanAbstentions:selected.filter(row=>row.label==="abstain").length,modelUnknown:scored.filter(row=>row.prediction.label==="unknown").length,rankSupport:ranked.length,rankAccuracy:ranked.length?ranked.filter(row=>row.label.rank===row.prediction.rank).length/ranked.length:null,gatePassed:false,admission:"External independent annotation/process review and preregistered acceptance thresholds remain required"}
}

/** Agreement measures annotation reliability, never classifier accuracy or permission to publish. */
export function compareHumanAnnotations(rawCorpus:unknown,rawFirst:unknown,rawSecond:unknown){
 const corpus=corpusSchema.parse(rawCorpus),first=annotationSchema.parse(rawFirst),second=annotationSchema.parse(rawSecond)
 if(first.annotatorId===second.annotatorId)throw Error("Distinct independent annotator IDs required")
 // Reuse the complete intake checks: exact spans, ranks, source hashes, splits and duplicates.
 evaluateHumanRecommendations(corpus,first);evaluateHumanRecommendations(corpus,second)
 const heldout=corpus.items.filter(item=>item.split==="heldout")
 const a=new Map(first.labels.map(label=>[label.id,label])),b=new Map(second.labels.map(label=>[label.id,label]))
 const paired=heldout.flatMap(item=>{const left=a.get(item.id),right=b.get(item.id);return left&&right?[{item,left,right}]:[]})
 const scored=paired.filter(row=>row.left.label!=="abstain"&&row.right.label!=="abstain")
 const agreements=scored.filter(row=>row.left.label===row.right.label).length
 const observed=scored.length?agreements/scored.length:null
 const expected=scored.length?labels.reduce((sum,label)=>sum+(scored.filter(row=>row.left.label===label).length/scored.length)*(scored.filter(row=>row.right.label===label).length/scored.length),0):null
 const ranked=scored.filter(row=>row.left.rank!==null&&row.right.rank!==null)
 const disagreements=paired.filter(row=>row.left.label!==row.right.label||row.left.rank!==row.right.rank).map(row=>({id:row.item.id,responseHash:row.item.responseHash,first:{label:row.left.label,rank:row.left.rank},second:{label:row.right.label,rank:row.right.rank}}))
 return{version:"semantic-human-agreement-v1",corpusHash:hash(JSON.stringify(corpus)),annotators:[first.annotatorId,second.annotatorId],heldoutCases:heldout.length,pairedHeldout:paired.length,missingEitherHeldout:heldout.length-paired.length,pairedAbstentions:paired.length-scored.length,scoredPairs:scored.length,labelAgreements:agreements,labelAgreement:observed,expectedAgreement:expected,cohenKappa:observed!==null&&expected!==null&&expected<1?(observed-expected)/(1-expected):null,pairedRankSupport:ranked.length,rankAgreement:ranked.length?ranked.filter(row=>row.left.rank===row.right.rank).length/ranked.length:null,rankAvailabilityDisagreements:scored.filter(row=>(row.left.rank===null)!==(row.right.rank===null)).length,disagreements,gatePassed:false,admission:"Agreement is not accuracy. Independent collection, heldout coverage and human adjudication remain required; no label is selected automatically."}
}
