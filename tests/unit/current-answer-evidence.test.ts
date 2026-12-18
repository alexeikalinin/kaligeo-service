import { createHash } from "node:crypto"
import { expect, it } from "vitest"
import { currentAnswerEligibility, currentAnswerProvenance } from "@/lib/analysis/current-answer-evidence"
import { buildSourceEvidence } from "@/lib/analysis/source-evidence"
import { responseMetadata } from "@/lib/ai-clients/response-metadata"
const hash=(s:string)=>createHash("sha256").update(s).digest("hex")
function fixture(){
 const row={id:"answer",platform:"PERPLEXITY",query:"q",response:"Brand",createdAt:new Date("2026-12-01T00:00:00Z")}
 const record={version:"answer-measurement-v1",answerId:row.id,jobId:"job",platform:row.platform,query:row.query,responseHash:hash(row.response),observedAt:row.createdAt.toISOString(),runKey:"audit",trial:0,requestContract:{panelHash:hash(JSON.stringify([row.query])),surfaces:[{platform:row.platform}]},sourceEvidence:{...buildSourceEvidence(row.response,["https://brand.test"]),responseMetadata:responseMetadata({finishReason:"stop"})},journalPersisted:false,extraSavedField:"retained"}
 return {row,record,snapshot:{answerProvenance:{[row.id]:record}}}
}
it("returns the original bound full record with native evidence even when the journal is off",()=>{
 const {row,record,snapshot}=fixture()
 expect(currentAnswerProvenance("job",row,snapshot)).toBe(record)
 expect(currentAnswerProvenance("job",row,snapshot)).toMatchObject({extraSavedField:"retained",journalPersisted:false,sourceEvidence:{nativeSupported:true,nativeStatus:"available"}})
 expect(currentAnswerEligibility("job",row,snapshot)).toMatchObject({usable:true,reason:null})
})
it("shares exact binding validation for text, identity, timestamp, run, trial and request scope",()=>{
 const {row,snapshot}=fixture()
 for(const changed of [{...row,id:"other"},{...row,platform:"CHATGPT"},{...row,query:"other"},{...row,response:"edited"},{...row,createdAt:undefined},{...row,createdAt:new Date("2026-12-02T00:00:00Z")}]){
  expect(currentAnswerProvenance("job",changed,snapshot)).toBeNull()
  expect(currentAnswerEligibility("job",changed,snapshot)).toMatchObject({usable:false,reason:"provenance-mismatch",metadata:undefined})
 }
 for(const mutate of [(r:ReturnType<typeof fixture>["record"])=>{r.jobId="other"},(r:ReturnType<typeof fixture>["record"])=>{r.runKey="monitor:other"},(r:ReturnType<typeof fixture>["record"])=>{r.trial=1},(r:ReturnType<typeof fixture>["record"])=>{r.requestContract.panelHash=hash("other")},(r:ReturnType<typeof fixture>["record"])=>{r.requestContract.surfaces=[{platform:"CHATGPT"}]}]){
  const f=fixture();mutate(f.record)
  expect(currentAnswerProvenance("job",f.row,f.snapshot)).toBeNull()
  expect(currentAnswerEligibility("job",f.row,f.snapshot).reason).toBe("provenance-mismatch")
 }
})
it("distinguishes a bound rejected response from absent or malformed legacy evidence",()=>{
 const {row,record,snapshot}=fixture()
 record.sourceEvidence.responseMetadata.refusal=true
 expect(currentAnswerProvenance("job",row,snapshot)).toBe(record)
 expect(currentAnswerEligibility("job",row,snapshot)).toMatchObject({usable:false,reason:"response-ineligible"})
 expect(currentAnswerProvenance("job",row,null)).toBeNull()
 expect(currentAnswerEligibility("job",row,null).reason).toBe("invalid-answer")
 expect(currentAnswerProvenance("job",row,{})).toBeNull()
 expect(currentAnswerEligibility("job",row,{}).reason).toBe("provenance-mismatch")
})
