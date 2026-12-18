import {expect,it} from "vitest"
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {prepareHumanReview} from "@/scripts/quality/prepare-human-review.mjs"
import {importReviewDecisions,reviewPacketHash,runReviewDecisions,privacyDecisionTemplate} from "@/scripts/quality/review-decisions.mjs"
import {exportSemanticCorpus} from "@/lib/quality/semantic-evaluation"
function fixture(){
 const manifest={version:"geo-live-pilot-manifest-v1",cases:[{id:"business",questions:["Question one","Question two"],platform:"SEARCH",names:["Target"],websiteUrl:"https://example.test"}]}
 const records=manifest.cases[0].questions.map((question,index)=>({filename:`business-q${index+1}-measured.json`,bytes:JSON.stringify({caseId:"business",question,platform:"SEARCH",trial:0,measured:{response:`Target answer ${index}`}})}))
 const packet=prepareHumanReview(manifest,records)
 const decisions={version:"semantic-privacy-decisions-v1",packetHash:reviewPacketHash(packet),reviewerId:"real-reviewer",reviewedAt:"2026-12-01T10:00:00Z",humanAttestation:true,decisions:packet.cases.map(item=>({caseId:item.caseId,responseHash:item.responseHash,sourceFileHash:item.sourceFileHash,decision:"approve",rationale:"Synthetic test attestation only; no real review claimed"}))}
 return {packet,decisions}
}
it("requires explicit decisions bound to the exact draft and produces existing export input with shared probe grouping",()=>{
 const {packet,decisions}=fixture(),result=importReviewDecisions(packet,decisions)
 expect(result.input).toHaveLength(2)
 expect(result.input[0].jobId).toBe(result.input[1].jobId)
 expect(result.audit).toMatchObject({gatePassed:false,independentLabelsCreated:false,accepted:2})
 const corpus=exportSemanticCorpus(result.input,"local-test-export-salt-32-characters-minimum")
 expect(new Set(corpus.items.map(item=>item.jobGroup)).size).toBe(1)
 expect(packet.cases.every(item=>item.privacyReviewed===false)).toBe(true)
 decisions.decisions[0].decision="exclude"
 expect(importReviewDecisions(packet,decisions).input.map(item=>item.question)).toEqual(["Question two"])
})
it("rejects absent attestations, stale hashes, future reviews, missing/duplicate/foreign decisions and extra authority fields",()=>{
 const {packet,decisions}=fixture()
 expect(()=>importReviewDecisions(packet,undefined)).toThrow()
 for(const field of [{humanAttestation:false},{reviewerId:""},{reviewedAt:"2999-01-01T00:00:00Z"},{packetHash:"0".repeat(64)},{gatePassed:true}])expect(()=>importReviewDecisions(packet,{...decisions,...field})).toThrow()
 for(const entries of [[],decisions.decisions.slice(1),[decisions.decisions[0],decisions.decisions[0]],decisions.decisions.map(item=>({...item,responseHash:"0".repeat(64)})),decisions.decisions.map(item=>({...item,sourceFileHash:"0".repeat(64)})),decisions.decisions.map(item=>({...item,caseId:"foreign-q1"})),decisions.decisions.map(item=>({...item,rationale:" "})),decisions.decisions.map(item=>({...item,decision:"pending"}))])expect(()=>importReviewDecisions(packet,{...decisions,decisions:entries})).toThrow()
 const changed=structuredClone(packet);changed.cases[0].text+="tampered";expect(()=>importReviewDecisions(changed,{...decisions,packetHash:reviewPacketHash(changed)})).toThrow("text changed")
})
it("rejects unsafe source identities and never writes inputs when no cases are approved",()=>{
 for(const mutate of [(item:Record<string,unknown>)=>item.sourceFile="../../outside.json",(item:Record<string,unknown>)=>item.domain="https://user:secret@example.test",(item:Record<string,unknown>)=>item.caseId="../business-q1"]){
  const {packet,decisions}=fixture();mutate(packet.cases[0]);decisions.packetHash=reviewPacketHash(packet);expect(()=>importReviewDecisions(packet,decisions)).toThrow()
 }
 const {packet,decisions}=fixture();for(const item of decisions.decisions)item.decision="exclude"
 expect(()=>importReviewDecisions(packet,decisions)).toThrow("No approved")
})
it("writes fixed private filenames into a new directory and refuses overwrite",()=>{
 const dir=mkdtempSync(join(tmpdir(),"geo-review-intake-")),{packet,decisions}=fixture()
 try{
  const packetPath=join(dir,"packet.json"),decisionPath=join(dir,"decisions.json"),out=join(dir,"output")
  writeFileSync(packetPath,JSON.stringify(packet));writeFileSync(decisionPath,JSON.stringify(decisions))
  expect(runReviewDecisions(packetPath,decisionPath,out)).toMatchObject({accepted:2,gatePassed:false})
  expect(statSync(out).mode&0o777).toBe(0o700)
  expect(statSync(join(out,"reviewed-input.json")).mode&0o777).toBe(0o600)
  expect(JSON.parse(readFileSync(join(out,"reviewed-input.json"),"utf8"))).toHaveLength(2)
  expect(()=>runReviewDecisions(packetPath,decisionPath,out)).toThrow()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

it("creates only an unattested pending decision template, never a reviewed input",()=>{
 const {packet}=fixture(),template=privacyDecisionTemplate(packet)
 expect(template).toMatchObject({humanAttestation:false,reviewerId:"",reviewedAt:"",packetHash:reviewPacketHash(packet)})
 expect(template.decisions.every(item=>item.decision==="pending"&&item.rationale==="")).toBe(true)
 expect(()=>importReviewDecisions(packet,template)).toThrow()
})
