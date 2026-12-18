import { createHash } from "node:crypto"
import { responseEligibility } from "../ai-clients/response-metadata"
import type { ResponseMetadata } from "../ai-clients/types"
import type { SourceEvidence } from "./source-evidence"
export type CurrentAnswerRow={id:string;platform:string;query:string;response:string;createdAt?:Date|string}
/** Only the binding fields below have been checked, not every stored passport field. */
export type CurrentAnswerProvenance={
 version:"answer-measurement-v1";answerId:string;jobId:string;platform:string;query:string;
 responseHash:string;runKey:"audit";trial:0;observedAt:string;
 requestContract:{panelHash:string;surfaces:{platform:string;[key:string]:unknown}[];[key:string]:unknown};
 sourceEvidence?:SourceEvidence;
 [key:string]:unknown;
}
function boundProvenance(jobId:string,row:CurrentAnswerRow,snapshot:unknown):{record:CurrentAnswerProvenance|null;reason:"invalid-answer"|"provenance-mismatch"|null}{
 const fail=(reason:"invalid-answer"|"provenance-mismatch")=>({record:null,reason})
 if(!snapshot||typeof snapshot!=="object"||!row.id||row.response.length>200000)return fail("invalid-answer")
 const p=(snapshot as {answerProvenance?:Record<string,unknown>}).answerProvenance?.[row.id] as {version?:string;answerId?:string;jobId?:string;platform?:string;query?:string;responseHash?:string;runKey?:string;trial?:number;observedAt?:string;requestContract?:{panelHash?:string;surfaces?:{platform?:string}[]};sourceEvidence?:{responseMetadata?:ResponseMetadata}}|undefined
 const hash=(s:string)=>createHash("sha256").update(s).digest("hex")
 const time=row.createdAt?new Date(row.createdAt):null
 if(!p||p.version!=="answer-measurement-v1"||p.answerId!==row.id||p.jobId!==jobId||p.platform!==row.platform||p.query!==row.query||p.responseHash!==hash(row.response)||p.runKey!=="audit"||p.trial!==0||!time||!Number.isFinite(time.getTime())||time.toISOString()!==p.observedAt||p.requestContract?.panelHash!==hash(JSON.stringify([row.query]))||p.requestContract.surfaces?.length!==1||p.requestContract.surfaces[0].platform!==row.platform)return fail("provenance-mismatch")
 return {record:p as CurrentAnswerProvenance,reason:null}
}
/** Rebind stored provenance to the current answer; missing legacy evidence stays null. */
export function currentAnswerProvenance(jobId:string,row:CurrentAnswerRow,snapshot:unknown):CurrentAnswerProvenance|null {
 return boundProvenance(jobId,row,snapshot).record
}
export function currentAnswerEligibility(jobId:string,row:CurrentAnswerRow,snapshot:unknown):{usable:boolean;reason:string|null;metadata:ResponseMetadata|undefined}{
 const bound=boundProvenance(jobId,row,snapshot)
 if(!bound.record)return {usable:false,reason:bound.reason,metadata:undefined}
 const metadata=bound.record.sourceEvidence?.responseMetadata
 // Semantic extraction needs an affirmatively complete answer. A saved normal
 // status cannot override truncation, refusal or filtering evidence alongside it.
 const usable=responseEligibility(metadata,row.response).recommendation&&metadata?.truncated===false&&metadata.refusal!==true&&!metadata.filterReason
 return{usable,reason:usable?null:"response-ineligible",metadata}
}
