import {z} from "zod"
import {panelReviewDraftSchema,panelDraftHash,validatePanelReviewDraft,proposedMonitoringSelection,type PanelReviewDraft} from "./panel-review-draft"
const digest=z.string().regex(/^[a-f0-9]{64}$/),id=z.string().regex(/^[a-z0-9-]{2,100}$/)
const rationale=z.string().trim().min(1).max(2000)
const decision=z.enum(["accept","changes_requested","reject"])
const groupDecision=z.object({groupId:id,groupHash:digest,decision,rationale,sourceEvidenceReviewed:z.boolean()}).strict()
const caseDecision=z.object({caseId:id,caseHash:digest,decision,rationale,scopeExclusionsReviewed:z.boolean(),groups:z.array(groupDecision).min(1).max(50)}).strict()
export const panelReviewDecisionSchema=z.object({version:z.literal("geo-panel-review-decisions-v1"),acceptanceScope:z.literal("limited-pilot"),draftHash:digest,sourceManifestHash:digest,reviewerId:z.string().regex(/^[A-Za-z0-9_-]{2,100}$/),reviewedAt:z.string().datetime({offset:true}),rationale,humanAttestation:z.literal(true),cases:z.array(caseDecision).min(1).max(20)}).strict()
type Case=PanelReviewDraft["cases"][number]
export const panelCaseReviewHash=(item:Case)=>panelDraftHash({version:"panel-case-review-binding-v1",item})
export const panelGroupReviewHash=(item:Case,groupId:string)=>{
 const group=item.groups.find(group=>group.id===groupId)
 if(!group)throw Error("Unknown panel review group")
 return panelDraftHash({version:"panel-group-review-binding-v1",caseId:item.id,profile:item.profile,metric:item.metric,geography:item.geography,group,questions:item.questions.filter(question=>question.groupId===groupId)})
}
function currentDraft(rawDraft:unknown,rawManifest:unknown){
 if(!validatePanelReviewDraft(rawDraft,rawManifest).valid)throw Error("Invalid or stale panel draft/source binding")
 return panelReviewDraftSchema.parse(rawDraft)
}
/** An unsigned template is not accepted by the decision importer. */
export function panelReviewDecisionTemplate(rawDraft:unknown,rawManifest:unknown){
 const draft=currentDraft(rawDraft,rawManifest)
 return{version:"geo-panel-review-decisions-v1",acceptanceScope:"limited-pilot",draftHash:draft.hash,sourceManifestHash:draft.source.hash,reviewerId:"",reviewedAt:"",rationale:"",humanAttestation:false,cases:draft.cases.map(item=>({caseId:item.id,caseHash:panelCaseReviewHash(item),decision:"pending",rationale:"",scopeExclusionsReviewed:false,groups:item.groups.map(group=>({groupId:group.id,groupHash:panelGroupReviewHash(item,group.id),decision:"pending",rationale:"",sourceEvidenceReviewed:false}))}))}
}

/** Records an explicit human attestation; it does not authenticate a person's identity,
 * grant database approvals, authorize provider calls, or change roadmap readiness.
 */
export function importPanelReviewDecisions(rawDraft:unknown,rawManifest:unknown,rawDecisions:unknown,now=new Date()){
 const draft=currentDraft(rawDraft,rawManifest),review=panelReviewDecisionSchema.parse(rawDecisions)
 const reviewedAt=Date.parse(review.reviewedAt),createdAt=Date.parse(draft.createdAt)
 if(!Number.isFinite(now.getTime())||!Number.isFinite(reviewedAt)||!Number.isFinite(createdAt)||reviewedAt>now.getTime()||reviewedAt<createdAt)throw Error("Future or pre-draft panel review time")
 if(review.draftHash!==draft.hash||review.sourceManifestHash!==draft.source.hash)throw Error("Stale panel review hashes")
 if(review.cases.length!==draft.cases.length||new Set(review.cases.map(item=>item.caseId)).size!==review.cases.length)throw Error("Every panel case requires exactly one explicit decision")
 const byCase=new Map(review.cases.map(item=>[item.caseId,item]))
 for(const item of draft.cases){
  const row=byCase.get(item.id)
  if(!row||row.caseHash!==panelCaseReviewHash(item))throw Error("Foreign or stale case review")
  if(row.groups.length!==item.groups.length||new Set(row.groups.map(group=>group.groupId)).size!==row.groups.length)throw Error("Every declared group requires exactly one explicit decision")
  const byGroup=new Map(row.groups.map(group=>[group.groupId,group]))
  for(const group of item.groups){
   const accepted=byGroup.get(group.id)
   if(!accepted||accepted.groupHash!==panelGroupReviewHash(item,group.id))throw Error("Foreign or stale group review")
  }
  if(row.decision==="accept"&&(!row.scopeExclusionsReviewed||row.groups.some(group=>group.decision!=="accept")))throw Error("Accepted case cannot contain unreviewed exclusions or unresolved groups")
 }
 const sourceEvidenceHumanReviewed=review.cases.every(item=>item.groups.every(group=>group.sourceEvidenceReviewed))
 const decisionsHash=panelDraftHash(review)
 const rejected=review.cases.some(item=>item.decision==="reject"||item.groups.some(group=>group.decision==="reject"))
 const allAccepted=review.cases.every(item=>item.decision==="accept"&&item.groups.every(group=>group.decision==="accept"))
 const status=allAccepted?"approved-offline" as const:rejected?"rejected" as const:"changes_requested" as const
 const report={version:"geo-panel-review-intake-v1" as const,status,acceptanceScope:"limited-pilot" as const,sourceEvidenceHumanReviewed,marketRepresentativenessValidated:false,fullMethodologyValidated:false,draftHash:draft.hash,sourceManifestHash:draft.source.hash,decisionsHash,reviewerId:review.reviewerId,reviewedAt:review.reviewedAt,rationale:review.rationale,cases:review.cases,humanAttestationRecorded:true,identityIndependentlyAuthenticated:false,paidCallsAllowed:false,answerTransferAllowed:false,databaseApprovalApplied:false,roadmapAcceptanceVerified:false,gatePassed:false}
 if(!allAccepted)return{artifact:null,report}
 const cases=draft.cases.map(item=>{
  const proposed=proposedMonitoringSelection(item)
  if(proposed.status!=="proposed"||proposed.missingGroupIds.length)throw Error("Accepted monitoring selection cannot omit declared groups")
  return{...item,monitoring:{...proposed,status:"accepted-offline" as const,humanReviewed:true,paidCallsAllowed:false,selectionHash:panelDraftHash({draftHash:draft.hash,caseHash:panelCaseReviewHash(item),limit:proposed.limit,questionIds:proposed.selectedQuestionIds,groupIds:proposed.coveredGroupIds})}}
 })
 const content={version:"geo-approved-panel-artifact-v1" as const,status:"approved-offline" as const,acceptanceScope:"limited-pilot" as const,sourceEvidenceHumanReviewed,marketRepresentativenessValidated:false,fullMethodologyValidated:false,draftHash:draft.hash,sourceManifestHash:draft.source.hash,decisionsHash,review:{reviewerId:review.reviewerId,reviewedAt:review.reviewedAt,rationale:review.rationale,humanAttestation:true,identityIndependentlyAuthenticated:false},cases,paidCallsAllowed:false,answerTransferAllowed:false,databaseApprovalApplied:false,roadmapAcceptanceVerified:false,gatePassed:false}
 return{artifact:{...content,hash:panelDraftHash(content)},report}
}

/** Recompute from the exact source and signed decisions; a self-attested artifact
 * or a modified counter cannot validate itself by merely updating its own hash.
 */
export function verifyAcceptedPanelArtifact(rawArtifact:unknown,rawDraft:unknown,rawManifest:unknown,rawDecisions:unknown,now=new Date()){
 try{
  const expected=importPanelReviewDecisions(rawDraft,rawManifest,rawDecisions,now).artifact
  return !!expected&&panelDraftHash(rawArtifact)===panelDraftHash(expected)
 }catch{return false}
}
