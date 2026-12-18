/* eslint-disable @typescript-eslint/no-explicit-any -- Optional browser runtime is injected without adding a production dependency. */
import * as React from "react"
import { createRequire } from "node:module"
import { renderToStaticMarkup } from "react-dom/server"
import { expect,it,vi,afterEach } from "vitest"
import { applyFactOperation,captureFactSource,readFactualAudit } from "@/lib/facts/journal"
import {factMap,factContext,factAnswer} from "@/tests/fixtures/factual-audit"
import {mapHash} from "@/lib/questions/business-map"
import {geoReportJob} from "@/tests/fixtures/geo-report"
import {reportDelivery} from "@/lib/report/report-delivery"
import {GeoMetricSummary} from "@/components/report/GeoMetricSummary"
import {SavedReportAnswers} from "@/components/report/SavedReportAnswers"
import {HistoricalReport} from "@/components/report/HistoricalReport"
import {savedReportAnswers} from "@/lib/report/report-state"
import { competitiveGapFixture } from "@/tests/fixtures/competitive-gaps"
import { readCompetitiveGapOperator,gapOperationSchema } from "@/lib/competitive-gaps/service"
afterEach(()=>vi.unstubAllGlobals())
const enabled=!!process.env.GEO_BROWSER_TEST_RUNTIME&&!!process.env.GEO_BROWSER_TEST_ESBUILD
const require=createRequire(import.meta.url)
it.runIf(enabled)("requires explicit competitive review, blocks conflict replay and clears confirmations on reload",async()=>{
 const {chromium}=require(process.env.GEO_BROWSER_TEST_RUNTIME!),esbuild=require(process.env.GEO_BROWSER_TEST_ESBUILD!)
 const bundle=esbuild.buildSync({stdin:{contents:'import * as React from "react";import {createRoot} from "react-dom/client";import {CompetitiveGapPanel} from "./components/admin/CompetitiveGapPanel";createRoot(document.getElementById("root")).render(React.createElement(CompetitiveGapPanel,{jobId:"fixture"}));',resolveDir:process.cwd(),loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,define:{"process.env.NODE_ENV":'"production"'}}).outputFiles[0].text
 const view=readCompetitiveGapOperator(competitiveGapFixture().job),browser=await chromium.launch({headless:true,chromiumSandbox:true})
 let posts=0
 const errors:string[]=[]
 try{
  const page=await browser.newPage();page.setDefaultTimeout(5000);page.on("pageerror",(error:Error)=>errors.push(error.message))
  await page.route("**/*",async(route:any)=>{
   const path=new URL(route.request().url()).pathname
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta charset="utf-8"><div id="root"></div><script src="/bundle.js"></script>'})
   if(path==="/bundle.js")return route.fulfill({contentType:"application/javascript",body:bundle})
   if(path!=="/api/report/fixture/competitive-gaps")return route.abort()
   if(route.request().method()==="POST"){posts++;gapOperationSchema.parse(route.request().postDataJSON());return route.fulfill({status:409,json:{error:"Injected conflict"}})}
   return route.fulfill({json:view})
  })
  await page.goto("https://fixture.test/");await page.getByText("Версия 0;",{exact:false}).waitFor()
  for(const [name,value] of Object.entries({topic:"ERP",quote:view.captures[1].text,rationale:"Лично проверена смысловая поддержка темы ERP.",coverageRationale:"Лично прочитан полный выбранный снимок клиента."}))await page.locator(`[name="${name}"]`).fill(value)
  for(const [name,value] of Object.entries({target:view.targets[0].id,competitor:view.competitors[0].id,own:view.captures[0].id,rival:view.captures[1].id,result:"not-observed-in-selected-captures"}))await page.locator(`[name="${name}"]`).selectOption(value)
  const save=page.getByRole("button",{name:"Сохранить ручную оценку"})
  await save.click();expect(posts).toBe(0)
  await page.locator('[name="humanAttestation"]').check();await page.locator('[name="participantAttestation"]').check();await save.click()
  await page.getByRole("alert").filter({hasText:"Конфликт"}).waitFor();expect(await save.isDisabled()).toBe(true);expect(posts).toBe(1)
  await page.getByRole("button",{name:"Обновить конкурентный реестр"}).click();await page.waitForFunction(()=>!document.querySelector("fieldset")?.disabled)
  expect(await page.locator('[name="humanAttestation"]').isChecked()).toBe(false);expect(await page.locator('[name="topic"]').inputValue()).toBe("");expect(posts).toBe(1);expect(errors).toEqual([])
 }finally{await browser.close()}
},30000)
it.runIf(enabled)("executes the real operator editor through explicit approval, exact claim, verdict and conflict reload",async()=>{
 const {chromium}=require(process.env.GEO_BROWSER_TEST_RUNTIME!)
 const esbuild=require(process.env.GEO_BROWSER_TEST_ESBUILD!)
 const bundle=esbuild.buildSync({stdin:{contents:'import * as React from "react"; import {createRoot} from "react-dom/client";import {FactualAuditPanel} from "./components/admin/FactualAuditPanel";createRoot(document.getElementById("root")).render(React.createElement(FactualAuditPanel,window.fixtureProps));',resolveDir:process.cwd(),sourcefile:"operator-test.tsx",loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,define:{"process.env.NODE_ENV":'"production"'}}).outputFiles[0].text
 const browser=await chromium.launch({headless:true,chromiumSandbox:true})
 let audit=readFactualAudit(null,mapHash(factMap)),conflict=false
 const operations:string[]=[],errors:string[]=[]
 const props={jobId:"fixture",entities:[{id:"brand",name:"Brand"}],answers:[{id:factAnswer.id,platform:factAnswer.platform,query:factAnswer.query,response:factAnswer.response}]}
 try{
 const page=await browser.newPage();page.setDefaultTimeout(5000);page.on("pageerror",(error:Error)=>errors.push(error.message))
 await page.route("**/*",async(route:any)=>{
  const url=new URL(route.request().url())
  if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:`<meta charset="utf-8"><div id="root"></div><script>window.fixtureProps=${JSON.stringify(props)}</script><script src="/bundle.js"></script>`})
  if(url.pathname==="/bundle.js")return route.fulfill({contentType:"application/javascript",body:bundle})
  if(url.pathname!=="/api/report/fixture/facts")return route.abort()
  if(route.request().method()==="POST"){
   const input=route.request().postDataJSON()
   if(conflict){conflict=false;return route.fulfill({status:409,json:{error:"Injected revision conflict"}})}
   expect(input.revision).toBe(audit.revision)
   const source=input.operation==="capture-source"?captureFactSource({url:input.url,status:200,headers:{"content-type":"text/html"},body:"<p>Адрес: Минск.</p>",redirects:[]},input.url,factContext.now):undefined
   audit=applyFactOperation(audit,input,{...factContext,source,answer:factAnswer});operations.push(input.operation)
  }
  return route.fulfill({json:{audit,readStatus:"verified",notes:["Isolated fixture; no external evidence"]}})
 })
 await page.goto("https://fixture.test/")
 await page.getByText("версия реестра 0",{exact:false}).waitFor()
 const form=async(operation:string)=>{const f=page.locator(`form:has(input[value="${operation}"])`);await f.locator("..").evaluate((node:HTMLDetailsElement)=>node.open=true);return f}
 const save=async(f:any,revision:number)=>{await f.getByRole("button",{name:"Сохранить операцию"}).click();try{await page.getByText(`версия реестра ${revision}`,{exact:false}).waitFor()}catch(error){throw Error(JSON.stringify({alerts:await page.locator("[role=alert]").allTextContents(),invalid:await f.evaluate((el:HTMLFormElement)=>[...el.elements].filter((x:any)=>x.validity&&!x.validity.valid).map((x:any)=>({name:x.name,message:x.validationMessage,value:x.value}))),operations,errors,cause:String(error)}))}}
 let f=await form("capture-source");await f.locator('[name="url"]').fill("https://brand.test/about");await save(f,1)
 f=await form("draft-fact")
 for(const [name,value] of Object.entries({factId:"address",entityId:"brand",predicate:"office-address",value:"Минск",sourceId:audit.sources[0].id,sourceQuote:"Адрес: Минск.",validFrom:"2026-01-01T00:00:00Z"})){const field=f.locator(`[name="${name}"]`);if(["entityId","sourceId"].includes(name))await field.selectOption(value);else await field.fill(value)}
 await save(f,2)
 f=await form("approve-fact");await f.locator('[name="fact"]').selectOption(JSON.stringify(["address",1]))
 const review=async(f:any)=>{await f.locator('[name="reviewerName"]').fill("QA operator");await f.locator('[name="rationale"]').fill("Compared exact source and claim in isolated fixture");await f.locator('[name="humanAttestation"]').check()}
 await f.getByRole("button",{name:"Сохранить операцию"}).click();expect(audit.factApprovals).toHaveLength(0)
 await review(f);await save(f,3)
 f=await form("register-claim");await f.locator('[name="fact"]').selectOption(JSON.stringify(["address",1]));await f.locator('[name="answer"]').selectOption(JSON.stringify(["query-result",factAnswer.id]));await f.locator('[name="quote"]').fill(factAnswer.response);await save(f,4)
 expect(audit.claims[0].start).toBe(0);expect(audit.claims[0].quote).toBe(factAnswer.response)
 f=await form("review-claim");await f.locator('[name="claimId"]').selectOption(audit.claims[0].id);await f.locator('[name="verdict"]').selectOption("correct");await review(f);await save(f,5)
 f=await form("capture-source");await f.locator('[name="url"]').fill("https://brand.test/about");conflict=true;await f.getByRole("button",{name:"Сохранить операцию"}).click();await page.getByRole("alert").filter({hasText:"Конфликт версии"}).waitFor();expect(await f.getByRole("button",{name:"Сохранить операцию"}).isDisabled()).toBe(true)
 await page.getByRole("button",{name:"Загрузить актуальный реестр"}).click();await f.getByRole("button",{name:"Сохранить операцию"}).waitFor({state:"visible"});await page.waitForFunction(()=>!document.querySelector('form input[value="capture-source"]')?.closest("form")?.querySelector("fieldset")?.disabled)
 expect(audit.revision).toBe(5);expect(operations).toEqual(["capture-source","draft-fact","approve-fact","register-claim","review-claim"]);expect(errors).toEqual([])
 }finally{await browser.close()}
},60000)
it.runIf(enabled)("renders current, partial and historical report evidence in an isolated browser without a legacy aggregate fallback",async()=>{
 const {chromium}=require(process.env.GEO_BROWSER_TEST_RUNTIME!),browser=await chromium.launch({headless:true,chromiumSandbox:true})
 try{const page=await browser.newPage();for(const state of ["measured","partial","historical"]){const job=geoReportJob();if(state==="partial")job.queryResults.shift();const input=state==="historical"?{...job,analysisSnapshot:null}:job,payload=reportDelivery(input).payload;vi.stubGlobal("React",React)
 const element=state==="historical"?React.createElement(HistoricalReport,{companyName:job.companyName,report:job.report,answers:savedReportAnswers(input,payload)}):React.createElement(React.Fragment,null,React.createElement(GeoMetricSummary,{payload}),React.createElement(SavedReportAnswers,{answers:savedReportAnswers(input,payload)}))
 await page.setContent(renderToStaticMarkup(element));expect(await page.locator("body").innerText()).toContain(state==="historical"?"Архивный отчёт":state==="partial"?"N/A":"50% (2/4)");expect(await page.getByRole("heading",{name:/Сохранённые ответы/}).count()).toBe(1)}
 }finally{await browser.close()}
},30000)
