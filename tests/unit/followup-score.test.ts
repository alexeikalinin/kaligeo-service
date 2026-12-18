import { afterEach, expect, it, vi } from "vitest"
import { geoReportJob } from "@/tests/fixtures/geo-report"
import { summarizeModelIdentity } from "@/lib/analysis/model-identity"
import { followupBaselineScore } from "@/lib/report/followup-score"
const m=vi.hoisted(()=>({send:vi.fn().mockResolvedValue({error:null})}))
vi.mock("resend",()=>({Resend:class{emails={send:m.send}}}))
import {sendFollowUpEmail} from "@/trigger/steps/deliver"
function job(id:string){
 const j=geoReportJob()
 return {...j,id,clientId:"owner",analysisSnapshot:{...j.analysisSnapshot,modelIdentity:summarizeModelIdentity(j.selectedPlatforms,j.generatedQueries,j.analysisSnapshot.measurementPassport.hash,j.queryResults.map(r=>({...r,status:"COMPLETED",sourceEvidence:{responseMetadata:{resolvedModel:`actual-${r.platform}`}}})))}}
}
afterEach(()=>vi.clearAllMocks())
it("uses canonical counters for a compatible baseline and keeps a genuine zero",()=>{
 const a=job("a"),b=job("b")
 expect(followupBaselineScore(a,b)).toBe(50)
 b.queryResults.forEach(r=>r.response="Other")
 expect(followupBaselineScore(a,b)).toBe(0)
})
it("rejects changed models, wrong owners and copied baselines",()=>{
 const a=job("a"),b=job("b")
 expect(followupBaselineScore(a,{...b,clientId:"someone-else"})).toBeNull()
 expect(followupBaselineScore(a,{...b,analysisSnapshot:{...b.analysisSnapshot,baselineSourceJobId:"a"}})).toBeNull()
 b.analysisSnapshot.modelIdentity.platforms[0].models=["changed"]
 expect(followupBaselineScore(a,b)).toBeNull()
})
it("does not invent a zero baseline or numeric growth in an email without a compatible comparison",async()=>{
 await sendFollowUpEmail({market:"ru",to:"qa@example.test",companyName:"Brand",overallScore:50,baselineScore:null,reportUrl:"https://example.test/report"})
 const email=m.send.mock.calls[0][0]
 expect(email.html).toContain("Динамика N/A")
 expect(email.subject).not.toContain("+50")
 expect(email.html).not.toContain("Ваша AI-видимость выросла")
})
it("does not mark a refused monthly email as delivered",async()=>{
 m.send.mockResolvedValueOnce({error:{message:"refused"}})
 await expect(sendFollowUpEmail({market:"by",deliveryKey:"audit-report/test",to:"qa@example.test",companyName:"Shop",overallScore:10,baselineScore:0,reportUrl:"https://example.test/report"})).rejects.toThrow("отклонил")
})
