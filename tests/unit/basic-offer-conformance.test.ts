import * as React from "react"
import {readFileSync} from "node:fs"
import {renderToStaticMarkup} from "react-dom/server"
import {afterEach,beforeEach,expect,it,vi} from "vitest"
import {TIER_CONFIG} from "@/lib/gates"
import {getRegion} from "@/lib/regions"
import {buildBasicDemo} from "@/app/report/demo/basic-demo"
import {BasicInsights} from "@/components/report/BasicInsights"
const m=vi.hoisted(()=>({host:"app.kaligeo.by",dashboard:vi.fn()}))
vi.mock("next/headers",()=>({headers:async()=>new Headers({host:m.host})}))
vi.mock("@/components/report/ReportDashboard",()=>({ReportDashboard:(props:unknown)=>{m.dashboard(props);return null}}))
import DemoReportPage from "@/app/report/demo/page"
import PricingPage from "@/app/pricing/page"
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal("React",React)})
afterEach(()=>vi.unstubAllGlobals())
it("demonstrates the complete BASIC panel with canonical counts, grounded alternatives and no invented defects",()=>{
 const demo=buildBasicDemo(),config=TIER_CONFIG.BASIC
 expect(demo.analysis.questionCount).toBe(config.queryCount)
 expect(demo.job.queryResults).toHaveLength(config.queryCount*config.platforms.length)
 expect(new Set(demo.job.queryResults.map(row=>row.query)).size).toBe(15)
 for(const platform of config.platforms)expect(demo.job.queryResults.filter(row=>row.platform===platform)).toHaveLength(15)
 expect(demo.report.overallScore).toBe(demo.analysis.rate)
 expect(demo.report.weakPoints).toEqual([]);expect(demo.analysis.actions).toEqual([])
 expect(demo.analysis.competitors).toHaveLength(3)
 for(const alternative of demo.analysis.competitors)expect(demo.job.queryResults.some(row=>row.query===alternative.query&&row.response.includes(alternative.name)&&row.response.includes(alternative.quote))).toBe(true)
 expect(demo.analysis.limitations[0]).toContain("синтетические")
})
it.each(["by","ru"] as const)("uses regional %s prices and preserves BASIC PDF, full journal and alternatives in the real demo entry",async market=>{
 m.host=`app.kaligeo.${market}`
 const markup=renderToStaticMarkup(await DemoReportPage())
 const prices=getRegion(market).prices
 for(const price of Object.values(prices))expect(markup).toContain(price.label)
 expect(markup).not.toContain("175 BYN");expect(markup).not.toContain("Топ-3 проблемы")
 expect(markup).not.toContain("PDF и план (от Стандарта)");expect(markup).not.toContain("15–30 минут")
 expect(markup).toContain("PDF-отчёт");expect(markup).toContain("Полный журнал")
 expect(m.dashboard.mock.calls[0][0]).toMatchObject({measurementMode:true,basicAnalysis:{answerCount:45,questionCount:15}})
})
it.each(["by","ru"] as const)("offers the same BASIC tariff on %s pricing without hiding evidence actions behind the 30/60/90 flag",async market=>{
 m.host=`app.kaligeo.${market}`
 const markup=renderToStaticMarkup(await PricingPage({searchParams:Promise.resolve({})}))
 const basic=markup.slice(markup.indexOf("Базовый"),markup.indexOf("Стандарт"))
 expect(basic).toContain(getRegion(market).prices.basic.label)
 expect(basic).toContain("API-платформ: 3");expect(basic).toContain("Вопросов: 15")
 expect(basic).toContain("PDF-отчёт");expect(basic).toContain("Полный журнал вопросов и ответов")
 expect(basic).toContain("До трёх альтернатив из исходных ответов")
 expect(basic).toContain("Адресные действия при наличии доказательств")
 expect(TIER_CONFIG.BASIC.hasActionPlan).toBe(false);expect(TIER_CONFIG.BASIC.hasPdf).toBe(true)
})
it("renders BASIC alternatives with their actual quote and leaves unknown remediation explicit",()=>{
 const html=renderToStaticMarkup(React.createElement(BasicInsights,{analysis:buildBasicDemo().analysis}))
 expect(html).toContain("До трёх альтернатив из ответов")
 expect(html).toContain("Конкурент 1");expect(html).toContain("Учебный ответ")
 expect(html).toContain("Адресные действия: N/A")
})

it.each(["by","ru"] as const)("keeps %s structured offers consistent with canonical regional prices",market=>{
 const html=readFileSync(`landing/${market}/index.html`,"utf8"),prices=getRegion(market).prices
 const offers:Record<string,unknown>[]=[]
 function collect(value:unknown){
  if(Array.isArray(value)){value.forEach(collect);return}
  if(!value||typeof value!=="object")return
  const object=value as Record<string,unknown>
  if(object["@type"]==="Offer"&&typeof object.price==="string")offers.push(object)
  Object.values(object).forEach(collect)
 }
 for(const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi))collect(JSON.parse(match[1]))
 expect(offers.length).toBeGreaterThanOrEqual(3)
 for(const offer of offers){
  const name=String(offer.name??"")
  const tier=/Старт|Базов/i.test(name)?"basic":/Профи|Стандарт/i.test(name)?"standard":/Агентск|Продвинут/i.test(name)?"advanced":null
  if(!tier)continue
  expect(offer.priceCurrency).toBe(prices[tier].currency)
  expect(Number(offer.price)).toBe(Number(prices[tier].label.replace(/[^\d.,]/g,"").replace(",",".")))
 }
})

it.each(["by","ru"] as const)("keeps %s landing BASIC entitlements while clarifying observed alternatives rather than a market top three",market=>{
 const html=readFileSync(`landing/${market}/index.html`,"utf8")
 const start=html.indexOf('<div class="name">Базовый</div>')
 const basic=html.slice(start,html.indexOf("</ul>",start))
 expect(basic).toContain("15 вопросов × 3 API-платформы")
 expect(basic).toContain("до трёх альтернатив из AI-ответов")
 expect(basic).toContain("Полный журнал вопросов и ответов")
 expect(basic).toContain(market==="by" ? "PDF, текст для одной страницы и план на 7 дней" : "PDF-отчёт на 6 страниц")
 expect(basic).not.toContain("топ-3 конкурента")
 expect(basic).not.toMatch(/(?:топ-3|три|3) проблем/iu)
 const scripts=[...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match=>JSON.parse(match[1]))
 expect(JSON.stringify(scripts)).toContain("до трёх наблюдаемых альтернатив из сохранённых AI-ответов")
})

it("does not advertise stale regional RUB amounts above the existing tariff amounts",()=>{
 const prices=getRegion("ru").prices
 expect(prices.basic.amount).toBe(TIER_CONFIG.BASIC.priceRub)
 expect(prices.standard.amount).toBe(TIER_CONFIG.STANDARD.priceRub)
 expect(prices.advanced.amount).toBe(TIER_CONFIG.ADVANCED.priceRub)
})
