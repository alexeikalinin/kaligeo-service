import {expect,it} from "vitest"
import {exportSemanticCorpus,evaluateHumanRecommendations,compareHumanAnnotations} from "@/lib/quality/semantic-evaluation"
const salt="private-export-salt-01234567890123456789"
const row=(index:number)=>({jobId:`job-${index}`,domain:`brand${index}.test`,question:`question ${index}`,response:`Рекомендуем Brand${index}. Contact person${index}@example.test https://site.test/private?token=secret`,names:[`Brand${index}`],privacyReviewed:true})
function corpus(){return exportSemanticCorpus(Array.from({length:40},(_,index)=>row(index)),salt)}
function annotations(c=corpus()){return{version:"semantic-human-labels-v1",source:"human_independent",annotatorId:"reviewer-01",humanAttestation:true,labels:c.items.filter(item=>item.split==="heldout").map(item=>({id:item.id,responseHash:item.responseHash,label:"recommended",rank:null,evidence:{start:0,end:item.text.indexOf(".")+1,quote:item.text.slice(0,item.text.indexOf(".")+1)}}))}}
it("exports only reviewed redacted local content and pseudonymous group IDs",()=>{
 const c=corpus(),json=JSON.stringify(c)
 expect(json).not.toContain("token=secret");expect(json).not.toContain("person0@example.test");expect(json).not.toContain('"job-0"')
 expect(json).toContain("[URL]");expect(json).toContain("[EMAIL]")
 expect(()=>exportSemanticCorpus([{...row(0),privacyReviewed:false}],salt)).toThrow()
 expect(exportSemanticCorpus([row(1)],salt)).toEqual(exportSemanticCorpus([row(1)],salt))
})
it("assigns transitive shared job/question/domain components to one split",()=>{
 const rows=[row(0),{...row(1),jobId:"job-0"},{...row(2),question:"question 1"},{...row(3),domain:"brand2.test"}]
 const c=exportSemanticCorpus(rows,salt)
 expect(new Set(c.items.map(item=>item.split)).size).toBe(1)
 const mixed=corpus(),a=mixed.items[0],b=mixed.items.find(item=>item.split!==a.split)!
 b.domainGroup=a.domainGroup
 expect(()=>evaluateHumanRecommendations(mixed,annotations(mixed))).toThrow("leakage")
})
it("checks exact evidence/hash and reports per-class quality without automatically admitting the model",()=>{
 const c=corpus(),labels=annotations(c),report=evaluateHumanRecommendations(c,labels)
 expect(report.classes.find(item=>item.label==="recommended")?.precision).toBe(1)
 expect(report.unannotatedHeldout).toBe(0);expect(report.gatePassed).toBe(false)
 labels.labels[0].evidence.quote="invented"
 expect(()=>evaluateHumanRecommendations(c,labels)).toThrow("span")
 const stale=annotations(c);stale.labels[0].responseHash="stale"
 expect(()=>evaluateHumanRecommendations(c,stale)).toThrow("stale")
})
it("distinguishes human abstention, missing labels and model unknown from absent",()=>{
 const c=corpus(),base=annotations(c)
 const labels={...base,labels:[{...base.labels[0],label:"abstain",evidence:null}]}
 const report=evaluateHumanRecommendations(c,labels)
 expect(report.humanAbstentions).toBe(1);expect(report.unannotatedHeldout).toBe(report.heldoutCases-1)
 expect(report.classes.find(item=>item.label==="absent")?.support).toBe(0)
 expect(()=>evaluateHumanRecommendations(c,{...base,source:"synthetic_seed"})).toThrow()
 expect(()=>evaluateHumanRecommendations(c,{...base,labels:[base.labels[0],base.labels[0]]})).toThrow("Duplicate")
})
it("computes paired human agreement independently of classifier predictions",()=>{
 const c=corpus(),first=annotations(c);first.labels=first.labels.slice(0,4)
 expect(first.labels).toHaveLength(4)
 first.labels.forEach((label,index)=>{label.label=index<2?"recommended":"mentioned"})
 const second=structuredClone(first);second.annotatorId="reviewer-02";second.labels[1].label="mentioned"
 const report=compareHumanAnnotations(c,first,second)
 expect(report).toMatchObject({scoredPairs:4,labelAgreements:3,labelAgreement:0.75,expectedAgreement:0.5,cohenKappa:0.5,gatePassed:false})
 expect(report.disagreements.map(item=>item.id)).toEqual([first.labels[1].id])
 expect(JSON.stringify(report)).not.toContain(c.items[0].text)
})
it("separates missing annotations, abstentions and unsupported chance correction",()=>{
 const c=corpus(),first=annotations(c),second={...annotations(c),annotatorId:"reviewer-02"}
 expect(compareHumanAnnotations(c,first,second).cohenKappa).toBeNull()
 const abstaining={...second,labels:[{...second.labels[0],label:"abstain",evidence:null}]}
 const report=compareHumanAnnotations(c,first,abstaining)
 expect(report).toMatchObject({pairedHeldout:1,pairedAbstentions:1,scoredPairs:0,labelAgreement:null,cohenKappa:null,rankAgreement:null})
 expect(report.missingEitherHeldout).toBe(report.heldoutCases-1)
})
it("rejects same reviewer, stale evidence and duplicate IDs before reporting agreement",()=>{
 const c=corpus(),first=annotations(c),second={...annotations(c),annotatorId:"reviewer-02"}
 expect(()=>compareHumanAnnotations(c,first,first)).toThrow("Distinct")
 second.labels[0].responseHash="stale";expect(()=>compareHumanAnnotations(c,first,second)).toThrow("stale")
 const duplicate={...annotations(c),annotatorId:"reviewer-02"};duplicate.labels.push(duplicate.labels[0])
 expect(()=>compareHumanAnnotations(c,first,duplicate)).toThrow("Duplicate")
})
it("keeps rank agreement and rank availability disagreements in separate denominators",()=>{
 const c=corpus(),first=annotations(c),second={...annotations(c),annotatorId:"reviewer-02"}
 first.labels[0].rank=1;second.labels[0].rank=2;first.labels[1].rank=1
 const report=compareHumanAnnotations(c,first,second)
 expect(report).toMatchObject({pairedRankSupport:1,rankAgreement:0,rankAvailabilityDisagreements:1})
 expect(report.disagreements).toHaveLength(2)
})
