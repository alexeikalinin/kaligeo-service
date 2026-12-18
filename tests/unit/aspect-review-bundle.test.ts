import {createHash} from "node:crypto"
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join,resolve} from "node:path"
import {spawnSync} from "node:child_process"
import {expect,it} from "vitest"
import type {z} from "zod"
import {ASPECT_SENTIMENT_VERSION,ASPECT_PUBLICATION_POLICY_VERSION} from "@/lib/analysis/aspect-sentiment"
import {aspectTargetHash,aspectAnnotationSchema} from "@/lib/quality/aspect-evaluation"
import {aspectAdmissionArtifactHash as hash,assessAspectAdmission} from "@/lib/quality/aspect-admission"
import {buildAspectReviewBundle} from "@/lib/quality/aspect-review-bundle"
type Annotation=z.infer<typeof aspectAnnotationSchema>
const sha=(text:string)=>createHash("sha256").update(text).digest("hex"),now=new Date("2026-12-08T00:00:00Z")
function fixture(){
 const item=(id:string,text:string,split:"dev"|"heldout")=>({id,entityId:"brand",text,responseHash:sha(text),names:["Brand"],otherEntityNames:["Other"],jobGroup:sha(id+"job"),questionGroup:sha(id+"question"),domainGroup:sha(id+"domain"),textGroup:sha(text),split,privacyReviewed:true as const})
 const corpus={version:"aspect-human-corpus-v1",items:[item("dev","Brand support is helpful.","dev"),item("positive","Brand delivery is fast.","heldout"),item("negative","Brand delivery is slow.","heldout")]}
 const label=(item:typeof corpus.items[number]):Annotation["labels"][number]=>({id:item.id,entityId:item.entityId,responseHash:item.responseHash,targetHash:aspectTargetHash(item),aspect:"delivery",label:item.id==="positive"?"positive":"negative",evidence:[{polarity:item.id==="positive"?"positive":"negative",span:{start:0,end:item.text.length,quote:item.text},targetSpan:{start:0,end:5,quote:"Brand"},aspectSpan:{start:6,end:14,quote:"delivery"},evaluationSpan:{start:18,end:22,quote:item.text.slice(18,22)}}]})
 const first:Annotation={version:"aspect-human-labels-v1",source:"human_independent",annotatorId:"first-human",humanAttestation:true,labels:corpus.items.filter(item=>item.split==="heldout").map(label)}
 const second={...structuredClone(first),annotatorId:"second-human"}
 const protocol={version:"aspect-validation-protocol-v1",rulesVersion:ASPECT_SENTIMENT_VERSION,publicationPolicyVersion:ASPECT_PUBLICATION_POLICY_VERSION,scope:{language:"en",businessProfile:"retailer",aspect:"delivery"},registeredAt:"2026-11-01T00:00:00Z",thresholds:{minHeldoutCases:1,minClassSupport:1,minPrecision:.5,minRecall:.5,minMacroF1:.5,maxHumanAbstentionRate:.5,maxModelUnknownRate:.5}}
 const plan={version:"aspect-review-plan-v1",protocol,protocolHash:hash(protocol),frozen:{corpusHash:hash(corpus),firstLabelsHash:hash(first),secondLabelsHash:hash(second)},ruleAuthorId:"rule-author",corpusCollectedAt:"2025-01-01T00:00:00Z",corpusFrozenAt:"2026-11-02T00:00:00Z",holdoutOpenedAt:"2026-11-03T00:00:00Z",labelsSealedAt:"2026-11-04T00:00:00Z",evaluatedAt:"2026-11-06T00:00:00Z",validUntil:"2027-01-01T00:00:00Z"}
 return {corpus,first,second,plan}
}
const build=(f:ReturnType<typeof fixture>,adjudication?:unknown)=>buildAspectReviewBundle(f.corpus,f.first,f.second,f.plan,adjudication,now)
it("materializes the exact per-aspect matrix with frozen hashes and an unsigned admission-compatible proposal",()=>{
 const f=fixture(),bundle=build(f)
 expect(build(f)).toEqual(bundle)
 expect(bundle).toMatchObject({reviewRequired:true,gatePassed:false,publicMetric:null,coverage:{heldoutCases:2,pairedLabels:2,agreed:2,adjudicated:0,scored:2,humanAbstentions:0},artifactProposal:{review:null}})
 expect(bundle.evaluation.confusion.find(row=>row.expected==="positive")?.cells.find(cell=>cell.actual==="positive")?.count).toBe(1)
 expect(bundle.evaluation.confusion.find(row=>row.expected==="negative")?.cells.find(cell=>cell.actual==="negative")?.count).toBe(1)
 expect(bundle.frozen).toMatchObject({...f.plan.frozen,evaluationHash:hash(bundle.evaluation)})
 expect(assessAspectAdmission(bundle.artifactProposal,{protocols:[f.plan.protocol],artifactDigests:[hash(bundle.artifactProposal)]},f.plan.protocol.scope,now).status).toBe("pending")
 // Synthetic review only: schema is compatible, but lack of class coverage still fails.
 const reviewed={...bundle.artifactProposal,review:{firstAnnotatorId:f.first.annotatorId,secondAnnotatorId:f.second.annotatorId,ruleAuthorId:f.plan.ruleAuthorId,reviewerId:"fourth-human",reviewedAt:"2026-11-07T00:00:00Z",recordHash:hash("synthetic-review"),realDataVerified:true,privacyReviewed:true,independenceVerified:true,perAspectEvaluationVerified:true,publicationPolicyReviewed:true,holdoutIsolationReviewed:true}}
 expect(assessAspectAdmission(reviewed,{protocols:[f.plan.protocol],artifactDigests:[hash(reviewed)]},f.plan.protocol.scope,now).reasons).toContain("preregistered-aspect-quality-thresholds-not-met")
})
function disagreement(){
 const f=fixture(),label=f.second.labels[0]
 label.label="unknown";label.evidence=label.evidence.map(e=>({...e,polarity:"unknown",aspectSpan:null,evaluationSpan:null}))
 f.plan.frozen.secondLabelsHash=hash(f.second)
 const adjudication={version:"aspect-human-adjudication-v1",adjudicatorId:"third-human",humanAttestation:true,reviewedAt:"2026-11-05T00:00:00Z",scope:f.plan.protocol.scope,...f.plan.frozen,decisions:[{...f.first.labels[0],rationale:"Synthetic human decision fixture only"}]}
 return {f,adjudication}
}
it("never resolves disagreement automatically and validates an explicitly independent adjudication",()=>{
 const {f,adjudication}=disagreement()
 expect(()=>build(f)).toThrow()
 const bundle=build(f,adjudication)
 expect(bundle.coverage).toMatchObject({agreed:1,adjudicated:1})
 expect(bundle.adjudication).toEqual({hash:hash(adjudication),adjudicatorId:"third-human",reviewedAt:adjudication.reviewedAt})
 expect(bundle.resolutions.find(row=>row.id==="positive")).toMatchObject({label:"positive",resolution:"human-adjudicated"})
 for(const field of [{adjudicatorId:f.first.annotatorId},{humanAttestation:false},{reviewedAt:f.plan.evaluatedAt},{corpusHash:sha("different")},{scope:{...f.plan.protocol.scope,aspect:"price"}}])expect(()=>build(f,{...adjudication,...field})).toThrow()
 expect(()=>build(f,{...adjudication,decisions:[...adjudication.decisions,...adjudication.decisions]})).toThrow()
 const stale=structuredClone(adjudication);stale.decisions[0].evidence[0].evaluationSpan!.quote="wrong"
 expect(()=>build(f,stale)).toThrow("span mismatch")
})
it("preserves explicit human abstentions separately and rejects missing scoped annotations",()=>{
 const f=fixture()
 for(const labels of [f.first,f.second])labels.labels[0]={...labels.labels[0],label:"abstain",evidence:[]}
 f.plan.frozen.firstLabelsHash=hash(f.first);f.plan.frozen.secondLabelsHash=hash(f.second)
 expect(build(f).evaluation).toMatchObject({heldoutCases:2,annotatedHeldout:2,humanAbstentions:1})
 f.second.labels.pop();f.plan.frozen.secondLabelsHash=hash(f.second)
 expect(()=>build(f)).toThrow("Every heldout")
})
it("rejects stale inputs, leakage, forged fields and chronology rather than copying asserted counts",()=>{
 const f=fixture()
 expect(()=>build({...f,plan:{...f.plan,protocolHash:sha("wrong")}})).toThrow("Frozen")
 const changed=fixture();changed.first.labels[0].evidence[0].evaluationSpan!.quote="wrong";changed.plan.frozen.firstLabelsHash=hash(changed.first)
 expect(()=>build(changed)).toThrow("span mismatch")
 const leak=fixture();leak.corpus.items[1].domainGroup=leak.corpus.items[0].domainGroup;leak.plan.frozen.corpusHash=hash(leak.corpus)
 expect(()=>build(leak)).toThrow("split leakage")
 expect(()=>buildAspectReviewBundle(f.corpus,f.first,f.second,{...f.plan,gatePassed:true},undefined,now)).toThrow()
 for(const field of [{holdoutOpenedAt:"2026-10-01T00:00:00Z"},{evaluatedAt:"2026-12-09T00:00:00Z"},{ruleAuthorId:f.first.annotatorId}])expect(()=>build({...f,plan:{...f.plan,...field}})).toThrow()
 expect(()=>build(f,{unused:true})).toThrow("No adjudication")
})
it("uses shared unknown-first classification rather than discarding unsupported neighbouring context",()=>{
 const f=fixture(),item=f.corpus.items[1]
 item.text+=" Brand allegedly leads.";item.responseHash=sha(item.text);item.textGroup=sha(item.text)
 for(const annotation of [f.first,f.second])annotation.labels[0]={...annotation.labels[0],responseHash:item.responseHash,label:"unknown",evidence:[{polarity:"unknown",span:{start:0,end:item.text.length,quote:item.text},targetSpan:{start:0,end:5,quote:"Brand"},aspectSpan:null,evaluationSpan:null}]}
 f.plan.frozen={corpusHash:hash(f.corpus),firstLabelsHash:hash(f.first),secondLabelsHash:hash(f.second)}
 const bundle=build(f)
 expect(bundle.evaluation.confusion.find(row=>row.expected==="unknown")?.cells.find(cell=>cell.actual==="unknown")?.count).toBe(1)
})
it("runs offline CLI with private no-overwrite output and no raw text in stdout",()=>{
 const dir=mkdtempSync(join(tmpdir(),"geo-aspect-bundle-")),f=fixture()
 try{
  const paths=["plan","corpus","first","second"].map(name=>join(dir,name+".json")),out=join(dir,"bundle.json")
  for(const [index,value] of [f.plan,f.corpus,f.first,f.second].entries())writeFileSync(paths[index],JSON.stringify(value))
  const args=[resolve("scripts/quality/aspect-review-bundle.mjs"),...paths,out],run=()=>spawnSync(process.execPath,args,{cwd:process.cwd(),env:{PATH:process.env.PATH},encoding:"utf8",timeout:20000})
  const result=run();expect(result.status).toBe(0);expect(JSON.parse(result.stdout)).toMatchObject({saved:true,heldoutCases:2,reviewRequired:true,gatePassed:false})
  expect(result.stdout).not.toContain("Brand delivery");expect(statSync(out).mode&0o777).toBe(0o600)
  const bytes=readFileSync(out,"utf8");expect(run().status).toBe(1);expect(readFileSync(out,"utf8")).toBe(bytes)
 }finally{rmSync(dir,{recursive:true,force:true})}
},30000)
