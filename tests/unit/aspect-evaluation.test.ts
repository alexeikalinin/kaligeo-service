import { createHash } from "node:crypto"
import { expect,it } from "vitest"
import { aspectTargetHash,evaluateHumanAspects,compareHumanAspectAnnotations } from "@/lib/quality/aspect-evaluation"
const hash=(text:string)=>createHash("sha256").update(text).digest("hex")
function fixture(){
 const item=(id:string,text:string,split:"dev"|"heldout")=>({id,entityId:"brand",text,responseHash:hash(text),names:["Brand"],otherEntityNames:["Other"],jobGroup:hash(id+"job"),questionGroup:hash(id+"question"),domainGroup:hash(id+"domain"),textGroup:hash(text),split,privacyReviewed:true as const})
 const heldout=item("heldout","Brand delivery is fast.","heldout")
 const corpus={version:"aspect-human-corpus-v1",items:[item("dev","Brand support is helpful.","dev"),heldout]}
 const label={id:heldout.id,entityId:heldout.entityId,responseHash:heldout.responseHash,targetHash:aspectTargetHash(heldout),aspect:"delivery",label:"positive",evidence:[{polarity:"positive",span:{start:0,end:23,quote:heldout.text},targetSpan:{start:0,end:5,quote:"Brand"},aspectSpan:{start:6,end:14,quote:"delivery"},evaluationSpan:{start:18,end:22,quote:"fast"}}]}
 const annotation={version:"aspect-human-labels-v1",source:"human_independent",annotatorId:"reviewer-a",humanAttestation:true,labels:[label]}
 return{corpus,annotation,label,heldout}
}
it("computes per-aspect quality from current text and separate target binding without admitting publication",()=>{
 const {corpus,annotation}=fixture(),result=evaluateHumanAspects(corpus,annotation)
 expect(result).toMatchObject({plannedAspectDecisions:4,annotatedAspectDecisions:1,missingAspectDecisions:3,scoredAspectDecisions:1,gatePassed:false,publicMetric:null})
 expect(result.classes.find(row=>row.label==="positive")).toMatchObject({support:1,predicted:1,truePositive:1,precision:1,recall:1})
 expect(result.byAspect.find(row=>row.aspect==="delivery")).toMatchObject({scored:1,correct:1,accuracy:1})
 expect(result.confusion.find(row=>row.expected==="positive")?.cells.find(row=>row.actual==="positive")?.count).toBe(1)
})
it("keeps missing annotations and explicit human abstentions distinct from negative sentiment",()=>{
 const {corpus,annotation}=fixture()
 expect(evaluateHumanAspects(corpus,{...annotation,labels:[]})).toMatchObject({missingAspectDecisions:4,scoredAspectDecisions:0})
 const result=evaluateHumanAspects(corpus,{...annotation,labels:[{...annotation.labels[0],label:"abstain",evidence:[]}]})
 expect(result).toMatchObject({humanAbstentions:1,scoredAspectDecisions:0,missingAspectDecisions:3})
 expect(result.classes.every(row=>row.precision===null&&row.recall===null)).toBe(true)
})
it("rejects AI source, absent attestation and caller-supplied accuracy or admission counters",()=>{
 const {corpus,annotation}=fixture()
 for(const changed of [{...annotation,source:"ai"},{...annotation,humanAttestation:false},{...annotation,accuracy:1},{...annotation,gatePassed:true}])expect(()=>evaluateHumanAspects(corpus,changed)).toThrow()
 expect(()=>evaluateHumanAspects({...corpus,items:corpus.items.map(item=>({...item,privacyReviewed:false}))},annotation)).toThrow()
})
it("rejects stale text, foreign entity/aliases, duplicate IDs and transitive split leakage",()=>{
 const {corpus,annotation}=fixture()
 expect(()=>evaluateHumanAspects({...corpus,items:corpus.items.map(item=>item.id==="heldout"?{...item,text:item.text+" Changed"}:item)},annotation)).toThrow("text hash mismatch")
 for(const change of [{entityId:"other"},{responseHash:hash("other")},{targetHash:hash("different-names")}])expect(()=>evaluateHumanAspects(corpus,{...annotation,labels:[{...annotation.labels[0],...change}]})).toThrow("Foreign or stale")
 expect(()=>evaluateHumanAspects({...corpus,items:[...corpus.items,corpus.items[0]]},annotation)).toThrow("Duplicate")
 expect(()=>evaluateHumanAspects(corpus,{...annotation,labels:[...annotation.labels,...annotation.labels]})).toThrow("Duplicate")
 expect(()=>evaluateHumanAspects({...corpus,items:corpus.items.map(item=>({...item,domainGroup:hash("same-domain")}))},annotation)).toThrow("split leakage")
})
it("requires exact nested evidence and binding to the approved target instead of a nearby entity",()=>{
 const {corpus,annotation,label}=fixture(),e=label.evidence[0]
 for(const changed of [
  {...e,evaluationSpan:{...e.evaluationSpan,quote:"slow"}},
  {...e,targetSpan:{start:6,end:14,quote:"delivery"}},
  {...e,span:{start:0,end:5,quote:"Brand"}},
  {...e,polarity:"negative"},
 ])expect(()=>evaluateHumanAspects(corpus,{...annotation,labels:[{...label,evidence:[changed]}]})).toThrow()
 expect(()=>evaluateHumanAspects(corpus,{...annotation,labels:[{...label,evidence:[]}]})).toThrow("evidence availability")
 expect(()=>evaluateHumanAspects(corpus,{...annotation,labels:[{...label,label:"target_absent",evidence:[]}]})).toThrow("target availability")
})
it("requires two opposite bound statements for a conflicting aspect without averaging them",()=>{
 const {corpus,annotation,label}=fixture()
 expect(()=>evaluateHumanAspects(corpus,{...annotation,labels:[{...label,label:"conflicting"}]})).toThrow("both polarities")
 const text="Brand delivery is fast. Brand delivery is slow.",heldout={...corpus.items[1],text,responseHash:hash(text),textGroup:hash(text)}
 const second={polarity:"negative",span:{start:24,end:text.length,quote:text.slice(24)},targetSpan:{start:24,end:29,quote:"Brand"},aspectSpan:{start:30,end:38,quote:"delivery"},evaluationSpan:{start:42,end:46,quote:"slow"}}
 const result=evaluateHumanAspects({...corpus,items:[corpus.items[0],heldout]},{...annotation,labels:[{...label,responseHash:heldout.responseHash,label:"conflicting",evidence:[label.evidence[0],second]}]})
 expect(result.classes.find(row=>row.label==="conflicting")).toMatchObject({support:1,truePositive:1})
})
it("compares distinct independent humans, preserves disagreements and never auto-adjudicates",()=>{
 const {corpus,annotation,label}=fixture(),second={...annotation,annotatorId:"reviewer-b",labels:[{...label,label:"unknown",evidence:label.evidence.map(e=>({...e,polarity:"unknown",aspectSpan:null,evaluationSpan:null}))}]}
 expect(()=>compareHumanAspectAnnotations(corpus,annotation,annotation)).toThrow("Distinct independent")
 const result=compareHumanAspectAnnotations(corpus,annotation,second)
 expect(result).toMatchObject({plannedAspectDecisions:4,pairedAspectDecisions:1,missingEither:3,scoredPairs:1,labelAgreement:0,gatePassed:false,publicMetric:null})
 expect(result.disagreements).toEqual([{id:"heldout",responseHash:label.responseHash,aspect:"delivery",first:"positive",second:"unknown"}])
})
it("marks per-aspect polarity unknown for unsupported negated context and distinguishes target absence",()=>{
 const {corpus,annotation,label}=fixture()
 const text="Brand delivery is not fast.",heldout={...corpus.items[1],text,responseHash:hash(text),textGroup:hash(text)}
 const unknown={...label,responseHash:heldout.responseHash,label:"unknown",evidence:[{polarity:"unknown",span:{start:0,end:text.length,quote:text},targetSpan:{start:0,end:5,quote:"Brand"},aspectSpan:null,evaluationSpan:null}]}
 const result=evaluateHumanAspects({...corpus,items:[corpus.items[0],heldout]},{...annotation,labels:[unknown]})
 expect(result.modelUnknown).toBe(1)
 expect(result.classes.find(row=>row.label==="unknown")?.truePositive).toBe(1)
 const absent={...heldout,text:"Other delivery is fast.",responseHash:hash("Other delivery is fast."),textGroup:hash("Other delivery is fast.")}
 expect(evaluateHumanAspects({...corpus,items:[corpus.items[0],absent]},{...annotation,labels:[{...label,responseHash:absent.responseHash,label:"target_absent",evidence:[]}]}).classes.find(row=>row.label==="target_absent")?.truePositive).toBe(1)
})
it("evaluates the same unknown-first publication policy when a positive fragment has unsupported context beside it",()=>{
 const {corpus,annotation,label}=fixture()
 const text="Brand delivery is fast. Brand allegedly leads.",heldout={...corpus.items[1],text,responseHash:hash(text),textGroup:hash(text)}
 const unknown={...label,responseHash:heldout.responseHash,label:"unknown",evidence:[{polarity:"unknown",span:{start:0,end:text.length,quote:text},targetSpan:{start:0,end:5,quote:"Brand"},aspectSpan:null,evaluationSpan:null}]}
 const result=evaluateHumanAspects({...corpus,items:[corpus.items[0],heldout]},{...annotation,labels:[unknown]})
 expect(result.publicationPolicyVersion).toBe("aspect-positive-answer-share-v1")
 expect(result.classes.find(row=>row.label==="unknown")?.truePositive).toBe(1)
 expect(result.classes.find(row=>row.label==="positive")?.predicted).toBe(0)
})
