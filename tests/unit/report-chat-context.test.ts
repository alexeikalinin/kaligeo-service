import { expect, it } from "vitest"
import { reportChatContext } from "@/lib/report/chat-context"
import { geoReportJob } from "@/tests/fixtures/geo-report"

it("uses canonical counters instead of a contradictory stored score or action promise",()=>{
 const job=geoReportJob()
 job.report.overallScore=99
 const context=reportChatContext(job)
 expect(context).toContain("Discovery: доля упоминаний: 50% (2/4)")
 expect(context).toContain("Recognition: доля упоминаний: 100% (2/2)")
 expect(context).toContain("OpenAI API: 50% (1/2)")
 expect(context).not.toContain("99/100")
 expect(context).toContain("не представляют автоматически")
 expect(context).toContain("Не выдумывай цитаты")
})
it("keeps historical and incomplete data unavailable, without filling from the old score",()=>{
 const job=geoReportJob()
 job.queryResults.pop()
 // A missing recognition response must not change discovery, or be invented by the chat.
 expect(reportChatContext(job)).toContain("Recognition: доля упоминаний: N/A (1/1)")
 job.queryResults.shift()
 expect(reportChatContext(job)).toContain("Discovery: доля упоминаний: N/A")
 expect(reportChatContext({...job,analysisSnapshot:null})).toContain("Исторический отчёт")
 expect(reportChatContext({...job,analysisSnapshot:null})).not.toContain("99/100")
})

it("only supplies bounded excerpts from canonical answer IDs, not excluded rows",()=>{
 const job=geoReportJob()
 job.queryResults[0].response="Brand "+"x".repeat(2000)
 job.queryResults.push({...job.queryResults[0],id:"outside",query:"not on the panel",response:"DO_NOT_INCLUDE"})
 const context=reportChatContext(job)
 expect(context).toContain('"id":"CHATGPT-0"')
 expect(context).toContain('"truncated":true')
 expect(context).not.toContain("DO_NOT_INCLUDE")
 expect(context).not.toContain("x".repeat(1201))
})
