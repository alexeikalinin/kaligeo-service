import { expect, it } from "vitest"
import { summarizeSearchPilot, searchPilotNotes, type SearchPilotPlan } from "@/lib/analysis/search-pilot-summary"
import { buildSourceEvidence } from "@/lib/analysis/source-evidence"
import { parseSearchResponse } from "@/lib/ai-clients/openai-search"
const plan:SearchPilotPlan={version:"search-pilot-v1",hash:"hash",platform:"OPENAI_SEARCH_BY_RU",passportHash:"passport",sourcePassportHash:"source",panelHash:"panel",runKey:"search:hash",questions:[{query:"q",names:["Brand"],entityId:"company",audienceId:"buyer",intent:"buy",metric:"company"}]}
function row(){
 const r=parseSearchResponse({status:"completed",model:"actual",output:[{type:"web_search_call",id:"s",status:"completed",action:{type:"search",sources:[{url:"https://brand.test/consulted-only"}]}},{type:"message",role:"assistant",id:"m",status:"completed",content:[{type:"output_text",text:"Brand",annotations:[]}]}]})
 return {platform:plan.platform,query:"q",trial:0,runKey:plan.runKey,status:"COMPLETED",response:r.response,sourceEvidence:{...buildSourceEvidence(r.response,r.citations,true),responseMetadata:r.metadata,searchExecution:r.searchExecution}}
}
it("measures an independent search panel and does not count consulted URLs as citations",()=>{
 const s=summarizeSearchPilot(plan,[row()],"https://brand.test",0)
 expect(s.mentionRate).toBe(100)
 expect(s.citationMetrics.platforms[0]).toMatchObject({ownedCitationRate:0,allDomainPairs:0})
 expect(s.modelIdentity.platforms[0].models).toEqual(["actual"])
 expect(searchPilotNotes({searchPilot_test:{plan,summary_0:s}}).join(" ")).toContain("не проверка ChatGPT Search")
})
it("preserves N/A for missing, failed search and duplicate evidence",()=>{
 expect(summarizeSearchPilot(plan,[],"https://brand.test",0).mentionRate).toBeNull()
 const r=row();r.sourceEvidence.searchExecution!.status="missing"
 expect(summarizeSearchPilot(plan,[r],"https://brand.test",0).citationMetrics.platforms[0].ownedCitationRate).toBeNull()
 const duplicate=summarizeSearchPilot(plan,[row(),r],"https://brand.test",0)
 expect(duplicate.mentionRate).toBeNull();expect(duplicate.citationMetrics.platforms[0].ownedCitationRate).toBeNull()
})
it("keeps ordinary audit and other trials out of the search result and its denominator",()=>{
 const unrelated=[{...row(),runKey:"audit"},{...row(),trial:1}]
 const s=summarizeSearchPilot(plan,unrelated,"https://brand.test",0)
 expect(s.eligible).toBe(0);expect(s.mentionRate).toBeNull()
 expect(s.citationMetrics.platforms[0].ownedCitationRate).toBeNull()
 expect(summarizeSearchPilot(plan,[row()],"https://brand.test",1).mentionRate).toBeNull()
})
