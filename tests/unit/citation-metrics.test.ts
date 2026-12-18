import { expect, it } from "vitest"
import { calculateCitationMetrics } from "@/lib/analysis/citation-metrics"
import { buildSourceEvidence } from "@/lib/analysis/source-evidence"
import { responseMetadata } from "@/lib/ai-clients/response-metadata"
const panel=[{platform:"PERPLEXITY",query:"q1"},{platform:"PERPLEXITY",query:"q2"}]
const row=(query:string,urls:string[],text="",finishReason="stop")=>({platform:"PERPLEXITY",query,trial:0,status:"COMPLETED",sourceEvidence:{...buildSourceEvidence(text,urls),responseMetadata:responseMetadata({finishReason})}})
it("separates answer-level owned citation rate from answer-domain citation share",()=>{
 const m=calculateCitationMetrics(panel,[row("q1",["https://www.brand.test/a","https://brand.test/b","https://other.test/x"]),row("q2",[],"https://brand.test/page")],"https://brand.test").platforms[0]
 expect(m.ownedCitationRate).toBe(50);expect(m.citationShare).toBe(50)
 expect(m.ownedAnswers).toBe(1);expect(m.allDomainPairs).toBe(2)
})
it("does not count lookalike domains and accepts owned subdomains",()=>{
 const m=calculateCitationMetrics(panel,[row("q1",["https://brand.test.evil.test"]),row("q2",["https://docs.brand.test"])],"https://brand.test").platforms[0]
 expect(m.ownedAnswers).toBe(1)
})
it("uses N/A for missing, unsupported, truncated or legacy observations",()=>{
 for(const rows of [[],[row("q1",[])],[row("q1",[],"","length"),row("q2",[])],[{...row("q1",[]),sourceEvidence:buildSourceEvidence("none")},row("q2",[])]]) {
  expect(calculateCitationMetrics(panel,rows,"https://brand.test").platforms[0].ownedCitationRate).toBeNull()
 }
})
it("returns zero rate but N/A share for a fully observed empty citation set",()=>{
 const m=calculateCitationMetrics(panel,[row("q1",[]),row("q2",[])],"https://brand.test").platforms[0]
 expect(m.ownedCitationRate).toBe(0);expect(m.citationShare).toBeNull()
})
it("ignores independent trials until their aggregation policy is implemented",()=>{
 const m=calculateCitationMetrics(panel,[{...row("q1",[]),trial:1},row("q2",[])],"https://brand.test").platforms[0]
 expect(m.unknown).toBe(1);expect(m.ownedCitationRate).toBeNull()
})
it("does not let a normal status override explicit refusal, filtering or truncation",()=>{
 for(const contradiction of [{refusal:true},{filterReason:"safety"},{truncated:true}]){
  const first=row("q1",["https://brand.test"])
  Object.assign(first.sourceEvidence.responseMetadata,contradiction)
  expect(first.sourceEvidence.responseMetadata.completionStatus).toBe("normal")
  const metric=calculateCitationMetrics(panel,[first,row("q2",[])],"https://brand.test").platforms[0]
  expect(metric).toMatchObject({eligible:1,excluded:1,unknown:0,ownedAnswers:0,ownedCitationRate:null,citationShare:null})
 }
})
it("keeps missing or unknown completion evidence unavailable instead of treating it as a complete uncited answer",()=>{
 for(const completion of [undefined,"unknown","unrecognized-terminal-status"]){
  const first=row("q1",["https://brand.test"])
  Object.assign(first.sourceEvidence.responseMetadata,{completionStatus:completion,truncated:false})
  const metric=calculateCitationMetrics(panel,[first,row("q2",[])],"https://brand.test").platforms[0]
  expect(metric).toMatchObject({eligible:1,unknown:1,excluded:0,ownedAnswers:0,ownedCitationRate:null})
 }
 const first=row("q1",[])
 Object.assign(first.sourceEvidence.responseMetadata,{truncated:null})
 expect(calculateCitationMetrics(panel,[first,row("q2",[])],"https://brand.test").platforms[0]).toMatchObject({eligible:1,unknown:1,excluded:0})
})
