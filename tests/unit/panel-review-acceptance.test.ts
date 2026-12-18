import {readFileSync,writeFileSync,mkdtempSync,existsSync,statSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join,resolve} from "node:path"
import {spawnSync} from "node:child_process"
import {expect,it} from "vitest"
import {createPanelReviewDraft,sealPanelReviewDraft,panelDraftHash} from "@/lib/quality/panel-review-draft"
import {panelReviewDecisionTemplate,importPanelReviewDecisions,verifyAcceptedPanelArtifact} from "@/lib/quality/panel-review-acceptance"
const source=JSON.parse(readFileSync('docs/quality/pilots/public-three-businesses-approved-2026-11-28.json','utf8'))
const now=new Date('2026-12-08T12:00:00Z')
// Synthetic verifier/transport fixture only; no real person approved the actual draft.
function fixture(draft=createPanelReviewDraft(source)){
 const template=panelReviewDecisionTemplate(draft,source)
 const review={...template,reviewerId:'synthetic-reviewer',reviewedAt:'2026-12-07T12:00:00Z',rationale:'Synthetic verifier fixture, not a real human review.',humanAttestation:true,cases:template.cases.map(item=>({...item,decision:'accept',rationale:'Synthetic case decision',scopeExclusionsReviewed:true,groups:item.groups.map(group=>({...group,decision:'accept',rationale:'Synthetic group decision',sourceEvidenceReviewed:true}))}))}
 return{draft,review}
}
it('creates an unsigned pending template which cannot be imported as actual approval',()=>{
 const {draft}=fixture(),before=JSON.stringify(draft),template=panelReviewDecisionTemplate(draft,source)
 expect(template).toMatchObject({acceptanceScope:'limited-pilot',humanAttestation:false,reviewerId:'',reviewedAt:''})
 expect(template.cases.every(item=>item.decision==='pending'&&item.groups.every(group=>group.decision==='pending'))).toBe(true)
 expect(()=>importPanelReviewDecisions(draft,source,template,now)).toThrow()
 expect(JSON.stringify(draft)).toBe(before)
})
it('binds a full explicit review to exact source/hash and produces only an offline limited-pilot artifact',()=>{
 const {draft,review}=fixture(),before=JSON.stringify(source),result=importPanelReviewDecisions(draft,source,review,now)
 expect(result.artifact).toMatchObject({status:'approved-offline',acceptanceScope:'limited-pilot',marketRepresentativenessValidated:false,fullMethodologyValidated:false,paidCallsAllowed:false,answerTransferAllowed:false,databaseApprovalApplied:false,gatePassed:false})
 expect(result.artifact!.cases.every(item=>item.monitoring.selectedQuestionIds.length===5&&item.monitoring.humanReviewed&&item.monitoring.paidCallsAllowed===false)).toBe(true)
 expect(result.report.identityIndependentlyAuthenticated).toBe(false)
 expect(verifyAcceptedPanelArtifact(result.artifact,draft,source,review,now)).toBe(true)
 expect(JSON.stringify(source)).toBe(before)
 expect(importPanelReviewDecisions(draft,source,review,now).artifact?.hash).toBe(result.artifact?.hash)
})
it('rejects partial, duplicate and foreign case/group decisions instead of silently approving a subset',()=>{
 for(const field of ['case-missing','case-duplicate','group-missing','group-duplicate','group-foreign'] as const){
  const {draft,review}=fixture()
  if(field==='case-missing')review.cases.pop()
  if(field==='case-duplicate')review.cases[1]=review.cases[0]
  if(field==='group-missing')review.cases[0].groups.pop()
  if(field==='group-duplicate')review.cases[0].groups[1]=review.cases[0].groups[0]
  if(field==='group-foreign')review.cases[0].groups[0].groupId='foreign-group'
  expect(()=>importPanelReviewDecisions(draft,source,review,now)).toThrow()
 }
})
it('rejects stale global, case and group hashes and changes to an otherwise valid draft',()=>{
 for(const field of ['draftHash','sourceManifestHash','caseHash','groupHash'] as const){
  const {draft,review}=fixture()
  if(field==='caseHash')review.cases[0].caseHash='a'.repeat(64)
  else if(field==='groupHash')review.cases[0].groups[0].groupHash='a'.repeat(64)
  else review[field]='a'.repeat(64)
  expect(()=>importPanelReviewDecisions(draft,source,review,now)).toThrow()
 }
 const {draft,review}=fixture();draft.cases[0].questions[0].query+=' Укажи варианты.'
 const {hash,...content}=draft;void hash
 expect(()=>importPanelReviewDecisions(sealPanelReviewDraft(content),source,review,now)).toThrow('Stale panel review hashes')
})
it('rejects future/pre-draft/invalid dates and unsupported human declarations',()=>{
 for(const reviewedAt of ['2026-12-09T00:00:00Z','2026-12-06T00:00:00Z']){
  const {draft,review}=fixture();expect(()=>importPanelReviewDecisions(draft,source,{...review,reviewedAt},now)).toThrow('review time')
 }
 const {draft,review}=fixture()
 expect(()=>importPanelReviewDecisions(draft,source,review,new Date('invalid'))).toThrow('review time')
 for(const changed of [{...review,humanAttestation:false},{...review,rationale:' '},{...review,acceptanceScope:'full-methodology'},{...review,gatePassed:true}])expect(()=>importPanelReviewDecisions(draft,source,changed,now)).toThrow()
 const noExclusions=fixture();noExclusions.review.cases[0].scopeExclusionsReviewed=false;expect(()=>importPanelReviewDecisions(noExclusions.draft,source,noExclusions.review,now)).toThrow('exclusions')
 const noEvidence=fixture();noEvidence.review.cases[0].groups[0].sourceEvidenceReviewed=false;const limited=importPanelReviewDecisions(noEvidence.draft,source,noEvidence.review,now);expect(limited.artifact).toMatchObject({acceptanceScope:'limited-pilot',sourceEvidenceHumanReviewed:false,fullMethodologyValidated:false,marketRepresentativenessValidated:false});expect(limited.report.sourceEvidenceHumanReviewed).toBe(false)
})
it('retains explicit changes/rejections without creating an approved artifact or rewriting the draft',()=>{
 const {draft,review}=fixture(),before=JSON.stringify(draft)
 review.cases[0].decision='changes_requested';review.cases[0].groups[0].decision='changes_requested'
 expect(importPanelReviewDecisions(draft,source,review,now)).toMatchObject({artifact:null,report:{status:'changes_requested',gatePassed:false}})
 review.cases[0].decision='reject';review.cases[0].groups[0].decision='reject'
 expect(importPanelReviewDecisions(draft,source,review,now)).toMatchObject({artifact:null,report:{status:'rejected'}})
 review.cases[0].decision='accept';expect(()=>importPanelReviewDecisions(draft,source,review,now)).toThrow('unresolved groups')
 expect(JSON.stringify(draft)).toBe(before)
})
it('does not trust an artifact which alters selected questions or rehashes fabricated counters/flags',()=>{
 const {draft,review}=fixture(),result=importPanelReviewDecisions(draft,source,review,now),forged=structuredClone(result.artifact!)
 forged.cases[0].monitoring.selectedQuestionIds.pop()
 const {hash,...content}=forged;void hash;forged.hash=panelDraftHash(content)
 expect(verifyAcceptedPanelArtifact(forged,draft,source,review,now)).toBe(false)
 expect(verifyAcceptedPanelArtifact({...result.artifact,fullMethodologyValidated:true},draft,source,review,now)).toBe(false)
})
it('refuses to accept a short selection which would omit one of the explicitly reviewed groups',()=>{
 const draft=createPanelReviewDraft(source);draft.cases[0].monitoringLimit=3
 const {hash,...content}=draft;void hash
 const revised=sealPanelReviewDraft(content),{review}=fixture(revised)
 expect(()=>importPanelReviewDecisions(revised,source,review,now)).toThrow('cannot omit declared groups')
})
it('runs offline CLI with unsigned templates, private immutable outputs and overwrite refusal',()=>{
 const dir=mkdtempSync(join(tmpdir(),'geo-panel-review-'))
 try{
  const {draft,review}=fixture(),draftPath=join(dir,'draft.json'),sourcePath=join(dir,'source.json'),decisionPath=join(dir,'decisions.json'),out=join(dir,'accepted')
  writeFileSync(draftPath,JSON.stringify(draft));writeFileSync(sourcePath,JSON.stringify(source))
  const run=(args:string[])=>spawnSync(process.execPath,[resolve('scripts/quality/panel-review-decisions.mjs'),...args],{encoding:'utf8',timeout:20000})
  expect(run(['template',draftPath,sourcePath,decisionPath]).status).toBe(0)
  expect(run(['template',draftPath,sourcePath,decisionPath]).status).toBe(1)
  expect(run(['import',draftPath,sourcePath,decisionPath,out]).status).toBe(1);expect(existsSync(out)).toBe(false)
  writeFileSync(decisionPath,JSON.stringify(review)) // Synthetic attestation transport fixture only.
  expect(run(['import',draftPath,sourcePath,decisionPath,out]).status).toBe(0)
  const artifact=join(out,'approved-panel.json'),before=readFileSync(artifact,'utf8')
  expect(statSync(out).mode&0o777).toBe(0o700);expect(statSync(artifact).mode&0o777).toBe(0o600)
  expect(run(['verify',draftPath,sourcePath,decisionPath,artifact]).status).toBe(0)
  expect(run(['import',draftPath,sourcePath,decisionPath,out]).status).toBe(1)
  expect(readFileSync(artifact,'utf8')).toBe(before)
 }finally{rmSync(dir,{recursive:true,force:true})}
},30000)
