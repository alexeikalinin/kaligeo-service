import {createHash} from "node:crypto"
import {literalMention} from "./entity-visibility"
export const ASPECT_SENTIMENT_VERSION="aspect-sentiment-experimental-v1" as const
export const ASPECT_PUBLICATION_POLICY_VERSION="aspect-positive-answer-share-v1" as const
export type Aspect="delivery"|"support"|"price"|"reliability"
export interface AspectEvidence {aspect:Aspect|null;polarity:"positive"|"negative"|"unknown";reason:string;span:{start:number;end:number;quote:string};targetSpan:{start:number;end:number;quote:string};aspectSpan:{start:number;end:number;quote:string}|null;evaluationSpan:{start:number;end:number;quote:string}|null}
const rules:{aspect:Aspect;names:string;positive:string;negative:string}[]=[
 {aspect:"delivery",names:"доставка|delivery",positive:"быстрая|оперативная|fast|reliable",negative:"медленная|ненадёжная|slow|unreliable"},
 {aspect:"support",names:"поддержка|support",positive:"быстрая|отзывчивая|responsive|helpful",negative:"медленная|безответная|slow|unhelpful"},
 {aspect:"price",names:"цена|price",positive:"низкая|доступная|low|affordable",negative:"высокая|завышенная|high|excessive"},
 {aspect:"reliability",names:"надёжность|надежность|reliability",positive:"высокая|high",negative:"низкая|low"},
]
const uncertainty=/[«»“”"]|(?:^|[^\p{L}])(?:не|нет|но|зато|однако|если|якобы|возможно|по словам|говорят|not|no|but|however|if|might|allegedly)(?=$|[^\p{L}])/iu
/** Deliberately narrow explicit target→aspect→evaluation grammar. No window sentiment or coreference. */
export function extractAspectSentiment(response:string,names:string[],otherEntityNames:string[]=[]){
 if(typeof response!=="string"||response.length>200000||!names.length||names.some(name=>!name.trim()))throw Error("Bounded response and approved target names required")
 const evidence:AspectEvidence[]=[]
 for(const match of response.matchAll(/[^.!?;\n]+[.!?;]?/gu)){
  const clause=match[0],base=match.index!
  const targets=names.map(name=>({name,index:literalMention(clause,name)})).filter(target=>target.index>=0).sort((a,b)=>a.index-b.index||b.name.length-a.name.length)
  if(!targets.length)continue
  const target=targets[0],targetStart=base+target.index
  const item:AspectEvidence={aspect:null,polarity:"unknown",reason:"unsupported-binding",span:{start:base,end:base+clause.length,quote:clause},targetSpan:{start:targetStart,end:targetStart+target.name.length,quote:response.slice(targetStart,targetStart+target.name.length)},aspectSpan:null,evaluationSpan:null}
  if(uncertainty.test(clause)){item.reason="quoted-negated-conditional-or-contrast";evidence.push(item);continue}
  if(otherEntityNames.filter(name=>!names.includes(name)).some(name=>name.trim()&&literalMention(clause,name)>=0)){item.reason="multiple-entities";evidence.push(item);continue}
  if(!/^\s*(?:у\s+)?$/iu.test(clause.slice(0,target.index))){evidence.push(item);continue}
  const suffix=clause.slice(target.index+target.name.length)
  for(const rule of rules){
   const parsed=new RegExp(`^\\s*[:,—-]?\\s*(${rule.names})(?:\\s+(?:is|was|была|был))?\\s*[:,—-]?\\s+(${rule.positive}|${rule.negative})(?=$|[^\\p{L}])`,`iu`).exec(suffix)
   if(!parsed)continue
   const consumed=parsed[0],rest=suffix.slice(consumed.length)
   // More predicates, conjunctions or unknown trailing context are not silently ignored.
   if(!/^[\s.!?;]*$/u.test(rest)){item.reason="compound-or-extra-context";break}
   const offset=base+target.index+target.name.length
   const aspectIndex=consumed.indexOf(parsed[1]),evaluationIndex=consumed.lastIndexOf(parsed[2])
   item.aspect=rule.aspect;item.polarity=new RegExp(`^(?:${rule.positive})$`,"iu").test(parsed[2])?"positive":"negative";item.reason="explicit-local-binding"
   item.aspectSpan={start:offset+aspectIndex,end:offset+aspectIndex+parsed[1].length,quote:parsed[1]}
   item.evaluationSpan={start:offset+evaluationIndex,end:offset+evaluationIndex+parsed[2].length,quote:parsed[2]}
   break
  }
  evidence.push(item)
 }
 const rawTarget=names.map(name=>({name,index:literalMention(response,name)})).find(target=>target.index>=0)
 if(rawTarget&&!evidence.length){const span={start:rawTarget.index,end:rawTarget.index+rawTarget.name.length,quote:response.slice(rawTarget.index,rawTarget.index+rawTarget.name.length)};evidence.push({aspect:null,polarity:"unknown",reason:"unsupported-target-segmentation",span,targetSpan:span,aspectSpan:null,evaluationSpan:null})}
 const aspects=rules.map(rule=>{const rows=evidence.filter(item=>item.aspect===rule.aspect),polarities=new Set(rows.map(item=>item.polarity));return{aspect:rule.aspect,state:polarities.size>1?"conflicting":rows.length?"experimental":"not_measured",positive:rows.filter(item=>item.polarity==="positive").length,negative:rows.filter(item=>item.polarity==="negative").length,value:null}})
 return {version:ASPECT_SENTIMENT_VERSION,responseHash:createHash("sha256").update(response).digest("hex"),admission:"experimental-not-independently-validated" as const,publicMetric:null,evidence,aspects,unknown:evidence.filter(item=>item.polarity==="unknown").length,targetAbsent:evidence.length===0}
}

/** Shared answer-level policy for offline evaluation and admitted publication.
 * Unknown target context takes precedence over a convenient known fragment.
 */
export function aspectAnswerState(diagnostic:ReturnType<typeof extractAspectSentiment>,aspect:Aspect){
 if(diagnostic.targetAbsent)return "target_absent" as const
 if(diagnostic.unknown>0)return "unknown" as const
 const item=diagnostic.aspects.find(value=>value.aspect===aspect)
 if(!item)return "unknown" as const
 if(item.state==="conflicting"||item.positive>0&&item.negative>0)return "conflicting" as const
 if(item.positive>0)return "positive" as const
 if(item.negative>0)return "negative" as const
 return "not_expressed" as const
}
