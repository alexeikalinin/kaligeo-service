import {expect,it} from "vitest"
import {buildBasicAnalysis} from "@/lib/report/basic-analysis"
import {basicHtml} from "@/lib/report/basic-html"
import {basicAnalysisForJob} from "@/lib/report/basic-report"
const rows=[{id:"a",platform:"CHATGPT",query:"Где купить консоль?",response:"Продавцы: GamePark и Rival.",brandMentioned:true},{id:"b",platform:"GEMINI",query:"Где купить консоль?",response:"Rival продаёт консоли.",brandMentioned:false},{id:"c",platform:"CHATGPT",query:"Где купить диски?",response:"Rival.",brandMentioned:false},{id:"d",platform:"GEMINI",query:"Где купить диски?",response:"Другой продавец.",brandMentioned:false}]
it("derives transparent metrics and grounded evidence without trusting false flags",()=>{const a=buildBasicAnalysis("GamePark",[...rows,rows[0],{...rows[1],id:"empty",query:"empty",response:""}], ["Rival","invented"]);expect(a.answerCount).toBe(4);expect(a.questionCount).toBe(2);expect(a.rate).toBe(25);expect(a.mentions).toBe(1);expect(a.questions[1].mentions).toBe(0);expect(a.competitors).toHaveLength(1);expect(a.competitors[0].mentions).toBe(3);expect(a.evidence[0].quote).toContain("GamePark");expect(a.actions).toHaveLength(3);expect(a.actions[0].query).toBe("Где купить диски?");expect(buildBasicAnalysis("GamePark",[{...rows[0],response:"Нет компании."}]).mentions).toBe(0)})
it("handles zero coverage without invented findings or divide by zero",()=>{const a=buildBasicAnalysis("Brand",[]);expect(a.rate).toBe(0);expect(a.evidence).toEqual([]);expect(a.summary).not.toContain("NaN");expect(a.competitors).toEqual([])})
it("excludes branded recognition prompts from BASIC and leaves other tiers unchanged",()=>{const job={tier:"BASIC",companyName:"GamePark",queryResults:[...rows,{...rows[0],id:"brand",query:'Что известно о компании «GamePark»? Укажи источники.'}],analysisSnapshot:null,report:{competitorMatrix:[{name:"Rival"}]}};expect(basicAnalysisForJob(job)?.answerCount).toBe(4);expect(basicAnalysisForJob({...job,tier:"ADVANCED"})).toBeUndefined()})
it("HTML includes full untruncated evidence and safely escapes source text",()=>{const long="prefix ".repeat(100)+"GamePark <script>alert(1)</script>";const answer={...rows[0],response:long};const html=basicHtml(buildBasicAnalysis("GamePark",[answer]),[answer],"https://example.com",null);expect(html).toContain("&lt;script&gt;");expect(html).not.toContain("<script>");expect(html).toContain(long.slice(0,500));expect(html).not.toContain("Action Plan")})

it("quotes the approved target of each question rather than another target's earlier mention",()=>{
 const answers=[{id:"a",platform:"CHATGPT",query:"qA",response:"Beta "+"context ".repeat(80)+"Alpha",brandMentioned:true}]
 const analysis=buildBasicAnalysis("Company",answers,[],["Alpha","Beta"],{a:["Alpha"]})
 expect(analysis.mentions).toBe(1)
 expect(analysis.evidence[0].quote).toContain("Alpha")
 expect(analysis.evidence[0].quote).not.toContain("Beta")
})
