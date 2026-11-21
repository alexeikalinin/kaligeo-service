import { expect, it } from "vitest"
import { responseMetadata, responseEligibility, type MetadataDialect } from "@/lib/ai-clients/response-metadata"
for(const [dialect,reason,status] of [
 ["openai","stop","normal"],["openai","length","truncated"],["openai","content_filter","filtered"],["openai","tool_calls","tool_call"],
 ["anthropic","end_turn","normal"],["anthropic","refusal","refusal"],["anthropic","pause_turn","tool_call"],
 ["gemini","STOP","normal"],["gemini","SAFETY","filtered"],["gemini","MAX_TOKENS","truncated"],
 ["yandex","ALTERNATIVE_FINAL","normal"],["yandex","ALTERNATIVE_TRUNCATED","truncated"],
 ["gigachat","stop","normal"],["gigachat","blacklist","filtered"],["gigachat","error","unknown"],
] as const)it(`${dialect}/${reason} -> ${status}`,()=>{
 expect(responseMetadata({dialect,finishReason:reason}).completionStatus).toBe(status)
})
it("does not consider missing or cross-provider/new reasons complete",()=>{
 for(const dialect of ["openai","anthropic","gemini","yandex","gigachat"] as MetadataDialect[]){
  expect(responseMetadata({dialect,finishReason:"NEW_UNKNOWN"})).toMatchObject({completionStatus:"unknown",truncated:null})
  expect(responseEligibility(responseMetadata({dialect}),"Brand").mention).toBe(false)
 }
 expect(responseMetadata({dialect:"anthropic",finishReason:"stop"}).completionStatus).toBe("unknown")
})
it("retains explicit refusals as observations but not recommendations/citations",()=>{
 const metadata=responseMetadata({dialect:"openai",finishReason:"stop",refusal:true})
 expect(responseEligibility(metadata,"I cannot answer")).toMatchObject({mention:true,citation:false,recommendation:false,status:"refusal"})
 expect(responseEligibility(metadata,"").mention).toBe(false)
})
it("does not lose a token-limit signal when a refusal is also present",()=>{
 const m=responseMetadata({dialect:"openai",finishReason:"length",refusal:true})
 expect(m.truncated).toBe(true);expect(responseEligibility(m,"partial refusal").mention).toBe(false)
})
