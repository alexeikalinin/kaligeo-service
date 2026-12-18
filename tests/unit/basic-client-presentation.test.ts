import {expect,it} from "vitest"
import {createHash} from "node:crypto"
import {basicClientPresentationForJob,type BasicClientRawCell} from "@/lib/report/basic-client-presentation"
import {basicClientHtml} from "@/lib/report/basic-html"
const hash=(text:string)=>createHash("sha256").update(text).digest("hex")
function fixture(){
 const at="2026-12-08T18:00:00.000Z",queries=["Где купить консоль в Минске?","Где купить игры в Минске?"],platforms=["CHATGPT","GEMINI","YANDEXGPT"]
 const cards=queries.map(query=>({query,entityId:"target",audienceId:"buyers",need:"Игры",intent:"choice",measurementIntent:"recommendation" as const,rationale:"accepted pilot",expectedAnswer:"sellers" as const,mentionRule:{metric:"seller" as const,names:["GamePark"],explanation:"canonical seller"},evidence:[],decision:"accept" as const,critique:"accepted"}))
 const cells:BasicClientRawCell[]=platforms.flatMap(platform=>queries.map((query,index)=>{const response=index===0?"GamePark / OtherStore. Rival <script>bad()</script>.":"Rival предлагает игры.",metadata={completionStatus:platform==="YANDEXGPT"?"unknown" as const:"normal" as const,resolvedModel:platform==="YANDEXGPT"?null:platform==="GEMINI"?"new-model":"requested-model-2026",requestId:null,responseId:null,finishReason:platform==="YANDEXGPT"?null:"stop",truncated:platform==="YANDEXGPT"?null:false,refusal:platform==="YANDEXGPT"?null:false,inputTokens:null,outputTokens:null};return{key:`${platform}-${index}`,platform,query,state:"responded",observedAt:at,responseHash:hash(response),requestedConfig:{model:"requested-model"},measured:{response,metadata}}}))
 const rows=cells.filter(c=>c.platform!=="YANDEXGPT").map(c=>({id:c.key,platform:c.platform,query:c.query,response:c.measured!.response,createdAt:at,brandMentioned:false}))
 const answerProvenance=Object.fromEntries(rows.map(row=>{const cell=cells.find(c=>c.key===row.id)!;return[row.id,{version:"answer-measurement-v1",answerId:row.id,jobId:"pilot",platform:row.platform,query:row.query,responseHash:cell.responseHash,runKey:"audit",trial:0,observedAt:at,requestContract:{panelHash:hash(JSON.stringify([row.query])),surfaces:[{platform:row.platform}]},sourceEvidence:{version:"source-evidence-v1",nativeSupported:false,nativeStatus:"unsupported",links:[],responseMetadata:cell.measured!.metadata}}]}))
 return{cells,job:{id:"pilot",tier:"BASIC",status:"FAILED",companyName:"GamePark",websiteUrl:"https://example.test",generatedQueries:queries,selectedPlatforms:platforms,queryResults:rows,analysisSnapshot:{scoreVersion:"entity-frequency-v1",entityMeasurementVersion:"current",questionCards:cards,answerProvenance},report:null}}
}
it("presents every planned cell and keeps the overall and incomplete question rates null",()=>{
 const {job,cells}=fixture(),p=basicClientPresentationForJob(job,cells,{alternativeNames:["Rival","Invented"]})
 expect(p.completionState).toBe("preliminary");expect(p.rate).toBeNull()
 expect(p.rawAnswerCount).toBe(6);expect(p.eligibleAnswerCount).toBe(4);expect(p.mentions).toBe(2)
 expect(p.journal).toHaveLength(6);expect(p.questions).toHaveLength(2);expect(p.questions.every(q=>q.rate===null)).toBe(true)
 expect(p.platforms.find(p=>p.platform==="YANDEXGPT")).toMatchObject({received:2,eligible:0,rate:null})
 expect(p.platforms.find(p=>p.platform==="GEMINI")?.modelMismatch).toBe(true)
 expect(p.alternatives).toHaveLength(1);expect(p.alternatives[0]).toMatchObject({name:"Rival",mentions:4,denominator:4})
 expect(job.queryResults.some(r=>r.id===p.alternatives[0].answerId&&r.response.includes(p.alternatives[0].quote))).toBe(true)
 expect(p.actions).toEqual([]);expect(p.actionsUnavailableReason).toContain("N/A")
})
it("attaches only observations bound to the exact preserved answer and escapes every full response",()=>{
 const {job,cells}=fixture(),first=cells[0],p=basicClientPresentationForJob(job,cells,{observations:[{answerId:first.key,responseHash:first.responseHash!,quote:"GamePark / OtherStore",observation:"Смешение названий требует проверки."},{answerId:first.key,responseHash:"wrong",quote:"GamePark",observation:"FORGED"}]})
 expect(p.evidence[0].warnings).toEqual(["Смешение названий требует проверки."])
 const html=basicClientHtml(p)
 expect(html).toContain("ПРЕДВАРИТЕЛЬНЫЙ");expect(html).toContain("НЕПОЛНЫЙ АУДИТ")
 expect(html).toContain("&lt;script&gt;bad()&lt;/script&gt;");expect(html).not.toContain("<script>")
 expect(html).not.toContain("FORGED");expect(html).toContain("Полный журнал: 6 исходных ответов")
 expect(html).toContain("Общий показатель не рассчитан")
})
it("rejects corrupted or duplicate raw evidence and never turns historical data into BASIC",()=>{
 const {job,cells}=fixture()
 expect(()=>basicClientPresentationForJob(job,[...cells,cells[0]])).toThrow("Ambiguous")
 expect(()=>basicClientPresentationForJob(job,cells.map((c,i)=>i===0?{...c,responseHash:"changed"}:c))).toThrow("integrity")
 expect(()=>basicClientPresentationForJob({...job,analysisSnapshot:null},cells)).toThrow("Historical")
})
it("keeps the actual multi-day period and treats a date-only reported version neutrally",()=>{
 const {job,cells}=fixture(),later="2026-12-09T08:45:00.000Z"
 for(const cell of cells.filter(c=>c.platform==="YANDEXGPT")){
  cell.observedAt=later
  cell.measured!.metadata={...cell.measured!.metadata,completionStatus:"normal",finishReason:"ALTERNATIVE_STATUS_FINAL",resolvedModel:"09.02.2025",truncated:false,refusal:null}
  const row={id:cell.key,platform:cell.platform,query:cell.query,response:cell.measured!.response,createdAt:later,brandMentioned:false}
  job.queryResults.push(row)
  const template=job.analysisSnapshot.answerProvenance["CHATGPT-0"]
  job.analysisSnapshot.answerProvenance[row.id]={...template,answerId:row.id,platform:row.platform,query:row.query,responseHash:cell.responseHash,observedAt:later,requestContract:{panelHash:hash(JSON.stringify([row.query])),surfaces:[{platform:row.platform}]},sourceEvidence:{...template.sourceEvidence,responseMetadata:cell.measured!.metadata}}
 }
 const p=basicClientPresentationForJob(job,cells),yandex=p.platforms.find(p=>p.platform==="YANDEXGPT")!
 expect(p.completionState).toBe("complete");expect(p.rate).toBe(50)
 expect(p.observedFrom).toBe("2026-12-08T18:00:00.000Z");expect(p.observedAt).toBe(later)
 expect(yandex.modelMismatch).toBe(false);expect(yandex.diagnostics.join(" ")).toContain("разные обозначения")
 expect(p.platforms.find(p=>p.platform==="GEMINI")!.modelMismatch).toBe(true)
 expect(basicClientHtml(p)).toContain("08.12.2026 — 09.12.2026")
 expect(p.limitations).not.toContain("Ответы с неизвестной metadata сохраняются в журнале, но исключаются из числителя и знаменателя упоминаний; общий показатель остаётся N/A.")
})
