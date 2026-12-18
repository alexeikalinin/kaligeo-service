import { createServer } from "node:http"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import { fetchPublicPage } from "./public-page-fetch"
import { htmlAttributes } from "./technical-page-audit"

export interface RenderedSignals { title:string;h1:string[];text:string;canonical:string[];robots:string[];jsonLd:{count:number;invalid:number} }
export type RenderedFailureReason="source-size-limit"|"fetch-timeout"|"runtime-unavailable"|"capture-unavailable"
export interface RenderedPageComparison {
 failureReason?:RenderedFailureReason;
 url:string;finalUrl:string|null;checkedAt:string;sourceHttpStatus:number|null;sourceContentType:string|null;status:"observed"|"partial"|"unknown";sourceHash:string|null;sourceBytes:number;embeddedResources:number;totalBytes:number;
 source:RenderedSignals|null;rendered:RenderedSignals|null;changes:{field:string;source:string|number;rendered:string|number}[];blocked:string[];limitations:string[]
}
export interface RenderedSelectionEntry {url:string;pageType:"service"|"category"|"product"|"about";rationale:string}
export interface RenderedSelectionPlan {version:"rendered-selection-v1";websiteUrl:string;profile:"local-service"|"retailer"|"b2b-product";hash:string;entries:RenderedSelectionEntry[];claim:"operator-selected-not-market-validated"}
export interface RenderedContentAudit {selectionPlan?:RenderedSelectionPlan;version:"rendered-content-v1";checkedAt:string;selection:"operator-representative";selected:number;observed:number;pages:RenderedPageComparison[];limitations:string[]}
interface NetworkGuard {server:string;close():Promise<void>}
interface RenderOptions {runtime?:RenderRuntime;fetchPage?:typeof fetchPublicPage;settleMs?:number;guardFactory?:()=>Promise<NetworkGuard>}
interface Route {request():{url():string};abort():Promise<void>}
interface Socket {url():string;close():void}
interface Page {setContent(html:string,options:{waitUntil:string;timeout:number}):Promise<void>;evaluate<T>(fn:()=>T):Promise<T>;close():Promise<void>;on(event:string,callback:(value:{text?():string;url?():string})=>void):void}
interface Context {route(pattern:string,callback:(route:Route)=>Promise<void>):Promise<void>;routeWebSocket(pattern:string,callback:(socket:Socket)=>void):Promise<void>;addInitScript(fn:()=>void):Promise<void>;newPage():Promise<Page>;on(event:string,callback:(page:Page)=>void):void}
interface Browser {newContext(options:Record<string,unknown>):Promise<Context>}
interface Server {wsEndpoint():string;close():Promise<void>;kill():Promise<void>}
export interface RenderRuntime {chromium:{launchServer(options:Record<string,unknown>):Promise<Server>;connect(endpoint:string):Promise<Browser>}}
const hash=(s:string)=>createHash("sha256").update(s).digest("hex")
const normalize=(s:string)=>s.replace(/\s+/g," ").trim()
const decode=(s:string)=>s.replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&quot;/gi,'"').replace(/&#39;/g,"'")
function plain(s:string){return normalize(decode(s.replace(/<[^>]*>/g," ")))}
export function sourceSignals(html:string,base:string):RenderedSignals{
 const meta=[...html.matchAll(/<meta\b[^>]*>/gi)].map(m=>htmlAttributes(m[0]))
 const blocks=[...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
 let invalid=0;for(const block of blocks)try{JSON.parse(block[1])}catch{invalid++}
 return{title:plain(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]??""),h1:[...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map(m=>plain(m[1])),
 text:plain(html.replace(/<(script|style|nav|footer|head|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi,"")),
 canonical:[...html.matchAll(/<link\b[^>]*>/gi)].map(m=>htmlAttributes(m[0])).filter(a=>(a.rel??"").toLowerCase().split(/\s+/).includes("canonical")).flatMap(a=>{try{return a.href?[new URL(a.href,base).href]:[]}catch{return[]}}),
 robots:meta.filter(a=>["robots","googlebot"].includes((a.name??"").toLowerCase())).map(a=>`${a.name.toLowerCase()}: ${normalize(a.content??"")}`),jsonLd:{count:blocks.length,invalid}}
}
const LIMITATIONS=["Изолированный offline DOM: HTML и ограниченные same-origin classic scripts/CSS встроены перед запуском. API-запросы, modules/imports, cookies, авторизация, workers и сторонние ресурсы не исполняются как в обычном браузере.","Сравнение показывает наблюдаемое изменение DOM, не индексирование и не вероятность цитирования. Основной текст — эвристическое извлечение без nav/footer/head/script/style; полная смысловая эквивалентность не установлена."]
function difference(source:RenderedSignals,rendered:RenderedSignals){
 const entries:[string,string|number,string|number][]=[["title",source.title,rendered.title],["h1",source.h1.join(" | "),rendered.h1.join(" | ")],["textCharacters",source.text.length,rendered.text.length],["textContentHash",hash(source.text),hash(rendered.text)],["canonical",source.canonical.join(" | "),rendered.canonical.join(" | ")],["robots",source.robots.join(" | "),rendered.robots.join(" | ")],["jsonLdBlocks",source.jsonLd.count,rendered.jsonLd.count],["invalidJsonLd",source.jsonLd.invalid,rendered.jsonLd.invalid]]
 return entries.filter(([,a,b])=>a!==b).map(([field,a,b])=>({field,source:a,rendered:b}))
}
function runtimeFromEnvironment():RenderRuntime|null{
 const runtimeModule=process.env.GEO_RENDERER_MODULE
 if(!runtimeModule)return null
 // Deployment/operator environment only; no runtime or executable paths exist in the task payload.
 const loaded=createRequire(import.meta.url)(runtimeModule) as RenderRuntime
 if(!loaded.chromium?.launchServer||!loaded.chromium?.connect)throw Error("Renderer runtime unavailable")
 return loaded
}
async function deadline<T>(work:Promise<T>,ms:number):Promise<T>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([work,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error("Render timeout")),ms)})])}finally{clearTimeout(timer)}}
async function denyProxy():Promise<NetworkGuard>{
 const proxy=createServer((_request,response)=>{response.writeHead(403);response.end()})
 proxy.on("connect",(_request,socket)=>socket.destroy())
 await new Promise<void>((resolve,reject)=>{proxy.once("error",reject);proxy.listen(0,"127.0.0.1",()=>{proxy.removeListener("error",reject);resolve()})})
 const address=proxy.address()
 if(!address||typeof address==="string")throw Error("Network guard unavailable")
 return{server:`http://127.0.0.1:${address.port}`,close:async()=>{proxy.closeAllConnections();await new Promise<void>(resolve=>proxy.close(()=>resolve()))}}
}
export async function captureRenderedPage(url:string,options:RenderOptions={}):Promise<RenderedPageComparison>{
 const checkedAt=new Date().toISOString(),result:RenderedPageComparison={url,finalUrl:null,checkedAt,sourceHttpStatus:null,sourceContentType:null,status:"unknown",sourceHash:null,sourceBytes:0,embeddedResources:0,totalBytes:0,source:null,rendered:null,changes:[],blocked:[],limitations:[...LIMITATIONS]}
 let server:Server|undefined,guard:NetworkGuard|undefined
 const recordBlocked=(value:string)=>{if(result.blocked.length<100)result.blocked.push(value)}
 const fetchDeadline=Date.now()+45_000;let resourceAttempts=0
 try{
  const runtime=options.runtime??runtimeFromEnvironment()
  if(!runtime){result.failureReason="runtime-unavailable";result.limitations.push("Browser runtime не настроен; JavaScript не исполнялся.");return result}
  const fetchPage=options.fetchPage??fetchPublicPage
  const page=await fetchPage(url)
  result.finalUrl=page.url;result.sourceHttpStatus=page.status;result.sourceContentType=page.headers["content-type"]??null
  if(page.status<200||page.status>=300||!/text\/html|application\/xhtml\+xml/i.test(page.headers["content-type"]??"")||(page.headers["content-encoding"]&&!/^identity$/i.test(page.headers["content-encoding"])))throw Error("Source HTML unavailable")
  const origin=new URL(page.url).origin
  result.sourceHash=hash(page.body);result.sourceBytes=Buffer.byteLength(page.body);result.totalBytes=result.sourceBytes
  result.source=sourceSignals(page.body,page.url)
  let html=page.body
  const flagNavigation=(code:string)=>{if(/\blocation\s*(?:\.\s*(?:href|assign|replace))?\s*(?:=|\()/i.test(code))recordBlocked("navigation-capable script excluded from complete-capture claim")}
  flagNavigation(html)
  const resources=[...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>|<link\b[^>]*>/gi)]
  for(const match of resources){
   const tag=match[0],attrs=htmlAttributes(tag.slice(0,tag.indexOf(">")+1)),script=/^<script/i.test(tag),style=!script&&(attrs.rel??"").toLowerCase().split(/\s+/).includes("stylesheet")
   const raw=script?attrs.src:style?attrs.href:undefined
   if(script&&(attrs.type??"").toLowerCase()==="module"){html=html.replace(tag,"");recordBlocked("module script excluded");continue}
   if(script&&attrs.type&&!/^(?:text|application)\/(?:javascript|ecmascript)(?:\s*;.*)?$/i.test(attrs.type))continue
   if(!raw)continue
   if(script&&(/\b(?:nomodule|async|defer)(?:\s|=|>)/i.test(tag.slice(0,tag.indexOf(">")+1))||attrs.integrity)){html=html.replace(tag,"");recordBlocked("unsupported script execution attributes excluded");continue}
   let resource:URL
   try{resource=new URL(decode(raw),page.url)}catch{html=html.replace(tag,"");recordBlocked("invalid resource URL");continue}
   if(resource.origin!==origin||resource.username||resource.password||!["http:","https:"].includes(resource.protocol)||resourceAttempts>=6||result.totalBytes>=2_000_000||Date.now()>fetchDeadline){html=html.replace(tag,"");recordBlocked(`resource excluded: ${resource.href}`);continue}
   try{
    resourceAttempts++
    const body=await fetchPage(resource.href,Math.min(500_000,2_000_000-result.totalBytes),{allowedOrigin:origin})
    const bytes=Buffer.byteLength(body.body);result.totalBytes+=bytes
    if(body.status!==200||!(script?/javascript|ecmascript/i:/text\/css/i).test(body.headers["content-type"]??"")||new URL(body.url).origin!==origin||body.headers["content-encoding"]&&!/^identity$/i.test(body.headers["content-encoding"])||result.totalBytes>2_000_000)throw Error("Resource unavailable")
    result.embeddedResources++
    if(script)flagNavigation(body.body)
    html=html.replace(tag,script?`<script>${body.body.replace(/<\/script/gi,"<\\/script")}</script>`:`<style>${body.body.replace(/<\/style/gi,"<\\/style")}</style>`)
   }catch{html=html.replace(tag,"");recordBlocked(`resource unavailable: ${resource.href}`)}
  }
  const policy="default-src 'none'; script-src 'none'; script-src-elem 'unsafe-inline'; script-src-attr 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'"
  html=html.replace(/<meta\b[^>]*>/gi,tag=>{if((htmlAttributes(tag)["http-equiv"]??"").toLowerCase()==="refresh"){recordBlocked("meta refresh excluded");return""}return tag})
  html=`<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}">`+html
  guard=await (options.guardFactory??denyProxy)()
  server=await runtime.chromium.launchServer({proxy:{server:guard.server,bypass:"<-loopback>"},headless:true,chromiumSandbox:true,timeout:10_000,...(process.env.GEO_RENDERER_EXECUTABLE?{executablePath:process.env.GEO_RENDERER_EXECUTABLE}:{}),args:["--disable-background-networking","--disable-component-update","--disable-domain-reliability","--disable-sync","--dns-prefetch-disable","--force-webrtc-ip-handling-policy=disable_non_proxied_udp"]})
  const browser=await runtime.chromium.connect(server.wsEndpoint())
  const context=await browser.newContext({offline:true,serviceWorkers:"block",acceptDownloads:false,permissions:[],bypassCSP:false,viewport:{width:1280,height:800}})
  await context.route("**/*",async route=>{recordBlocked(`network blocked: ${route.request().url()}`);await route.abort()})
  await context.routeWebSocket("**/*",socket=>{recordBlocked(`websocket blocked: ${socket.url()}`);socket.close()})
  await context.addInitScript(()=>{
   for(const name of ["RTCPeerConnection","webkitRTCPeerConnection","WebTransport","Worker","SharedWorker"]){try{Object.defineProperty(globalThis,name,{value:undefined,writable:false,configurable:false})}catch{/* unavailable API */}}
   Object.defineProperty(window,"open",{value:()=>null,writable:false,configurable:false})
  })
  const rendered=await context.newPage()
  context.on("page",popup=>{if(popup!==rendered){recordBlocked("popup blocked");void popup.close()}})
  rendered.on("console",message=>{const text=message.text?.()??"";if(/Content Security Policy|violates.*directive|Not allowed|Refused.*navigate|Unsafe attempt/i.test(text)&&result.blocked.length<100)recordBlocked(`CSP blocked: ${text.slice(0,250)}`)})
  const readDOM=()=>{
   const clean=document.body.cloneNode(true) as HTMLElement
   clean.querySelectorAll("script,style,nav,footer,head,noscript,template").forEach(n=>n.remove())
   const norm=(s:string)=>(s??"").replace(/\s+/g," ").trim()
   const blocks=[...document.querySelectorAll('script[type="application/ld+json"]')];let invalid=0;for(const b of blocks)try{JSON.parse(b.textContent??"")}catch{invalid++}
   return{title:norm(document.title),h1:[...document.querySelectorAll("h1")].map(n=>norm(n.textContent??"")),text:norm(clean.textContent??"").slice(0,1_000_000),canonical:[...document.querySelectorAll('link[rel~="canonical"]')].map(n=>n.getAttribute("href")??""),robots:[...document.querySelectorAll('meta[name="robots"],meta[name="googlebot"]')].map(n=>`${(n.getAttribute("name")??"").toLowerCase()}: ${norm(n.getAttribute("content")??"")}`),jsonLd:{count:blocks.length,invalid}}
  }
  let navigated=false
  rendered.on("framenavigated",frame=>{navigated=true;recordBlocked(`navigation excluded: ${frame.url?.()??"unknown"}`);void rendered.close()})
  rendered.on("pageerror",()=>recordBlocked("JavaScript execution error"))
  await deadline(rendered.setContent(html,{waitUntil:"domcontentloaded",timeout:8000}),9000)
  const settle=Math.min(1500,Math.max(0,options.settleMs??750));if(settle)await new Promise(resolve=>setTimeout(resolve,settle))
  if(navigated)throw Error("Document navigated outside capture")
  const baselineContext=await browser.newContext({offline:true,javaScriptEnabled:false,serviceWorkers:"block",acceptDownloads:false,permissions:[],bypassCSP:false})
  await baselineContext.route("**/*",route=>route.abort())
  await baselineContext.routeWebSocket("**/*",socket=>socket.close())
  const baselinePage=await baselineContext.newPage()
  await deadline(baselinePage.setContent(`<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}">`+page.body.replace(/<meta\b[^>]*>/gi,tag=>(htmlAttributes(tag)["http-equiv"]??"").toLowerCase()==="refresh"?"":tag),{waitUntil:"domcontentloaded",timeout:5000}),6000)
  result.source=await deadline(baselinePage.evaluate(readDOM),3000)
  result.source.canonical=result.source.canonical.flatMap(c=>{try{return c?[new URL(c,page.url).href]:[]}catch{return[]}})
  await baselinePage.close()
  result.rendered=await deadline(rendered.evaluate(readDOM),4000)
  if(navigated){result.rendered=null;throw Error("Document navigated outside capture")}
  result.rendered.canonical=result.rendered.canonical.flatMap(c=>{try{return c?[new URL(c,page.url).href]:[]}catch{return[]}})
  if(result.source.text.length>=1_000_000)recordBlocked("source DOM text size limit reached")
  if(result.rendered.text.length>=1_000_000)recordBlocked("rendered text size limit reached")
  result.changes=difference(result.source,result.rendered)
  result.blocked=[...new Set(result.blocked)].slice(0,100)
  result.status=result.blocked.length?"partial":"observed"
 }catch(error){
  result.failureReason=error instanceof Error&&error.message==="Page too large"?"source-size-limit":error instanceof Error&&error.message==="Fetch timeout"?"fetch-timeout":"capture-unavailable"
  if(result.failureReason==="source-size-limit")result.limitations.push("Исходный HTML превышает разрешённый предел размера; source/DOM не сравнивались. Отсутствие контента не установлено.")
  result.limitations.push("Capture недоступен: runtime, ограничение сети/ресурсов, неподдерживаемая страница или timeout. Ошибка не превращена в отсутствие контента.")}
 finally{if(server){try{await deadline(server.close(),2000)}catch{try{await server.kill()}catch{/* already stopped */}}}if(guard)await guard.close()}
 return result
}
export async function auditRenderedContent(websiteUrl:string,urls:string[],options:Omit<RenderOptions,"settleMs">={}):Promise<RenderedContentAudit>{
 const origin=new URL(websiteUrl).origin
 if(!urls.length||urls.length>3||new Set(urls).size!==urls.length)throw Error("Select one to three distinct representative URLs")
 for(const raw of urls){const u=new URL(raw);if(u.origin!==origin||u.username||u.password||u.hash||u.search)throw Error("Rendered URLs must match the audited origin without query or fragment")}
 const pages:RenderedPageComparison[]=[]
 for(const url of urls)pages.push(await captureRenderedPage(url,options))
 return{version:"rendered-content-v1",checkedAt:new Date().toISOString(),selection:"operator-representative",selected:pages.length,observed:pages.filter(p=>p.status==="observed").length,pages,limitations:["Оператор выбрал до трёх репрезентативных URL. Это не полный crawl и не доказательство полноты всех шаблонов сайта.",...LIMITATIONS]}
}
export function renderedAuditNotes(snapshot:unknown):string[]{
 const a=(snapshot as {renderedContentAudit?:RenderedContentAudit}|null)?.renderedContentAudit
 if(a?.version!=="rendered-content-v1")return[]
 let selectionNote="Профиль и роли выбранных страниц не сохранены; репрезентативность не подтверждена."
 if(a.selectionPlan){
  try{const plan=renderedSelectionPlan(a.selectionPlan.websiteUrl,a.selectionPlan.profile,a.selectionPlan.entries);if(plan.hash!==a.selectionPlan.hash||a.selectionPlan.claim!==plan.claim||a.selected!==plan.entries.length||a.pages.length!==plan.entries.length||a.pages.some((page,index)=>new URL(page.url).href!==plan.entries[index].url||page.finalUrl&&new URL(page.finalUrl).origin!==new URL(plan.websiteUrl).origin))throw Error("stale selection");selectionNote=`План ${plan.hash}; профиль ${plan.profile}; роли ${plan.entries.map(entry=>entry.pageType).join(", ")}. Выбор оператора не подтверждает рыночную репрезентативность.`}catch{return["JS/HTML comparison: N/A — сохранённый план выбора или область страниц изменились."]}
 }
 return[selectionNote,`JS/HTML comparison ${a.checkedAt}: DOM без обнаруженных исключений получен для ${a.observed}/${a.selected} выбранных URL в ограниченном offline runtime.`,...a.limitations,...a.pages.map(p=>`${p.url}: ${p.status}${p.failureReason?`; причина ${p.failureReason}`:""}; HTML hash ${p.sourceHash??"N/A"}; изменения ${p.changes.map(c=>`${c.field}: ${String(c.source).slice(0,160)} → ${String(c.rendered).slice(0,160)}`).join("; ")||"не установлены"}; заблокировано/не поддержано ${p.blocked.length}. ${p.status==="unknown"?"Нужна отдельная проверка; отсутствие контента не установлено.":"Причинное влияние на AI-видимость не установлено."}`)]
}

/** Explicit operator selection, never automatic certification of representativeness. */
export function renderedSelectionPlan(websiteUrl:string,profile:RenderedSelectionPlan["profile"],entries:RenderedSelectionEntry[]):RenderedSelectionPlan {
 const website=new URL(websiteUrl)
 if(!["http:","https:"].includes(website.protocol)||website.username||website.password)throw Error("Invalid audited website")
 if(!["local-service","retailer","b2b-product"].includes(profile)||!Array.isArray(entries)||entries.length<1||entries.length>3)throw Error("Select an explicit profile and one to three pages")
 const normalized=entries.map(entry=>{
  const url=new URL(entry.url)
  if(url.origin!==website.origin||url.search||url.hash||url.username||url.password||!["service","category","product","about"].includes(entry.pageType)||typeof entry.rationale!=="string"||entry.rationale.trim().length<10||entry.rationale.length>2000)throw Error("Invalid page selection scope or rationale")
  return{url:url.href,pageType:entry.pageType,rationale:entry.rationale.trim()}
 })
 if(new Set(normalized.map(entry=>entry.url)).size!==normalized.length)throw Error("Duplicate selected page")
 const contract={version:"rendered-selection-v1" as const,websiteUrl:website.href,profile,entries:normalized}
 return{...contract,hash:hash(JSON.stringify(contract)),claim:"operator-selected-not-market-validated"}
}
export async function auditRenderedSelection(websiteUrl:string,profile:RenderedSelectionPlan["profile"],entries:RenderedSelectionEntry[],options:Omit<RenderOptions,"settleMs">={}):Promise<RenderedContentAudit>{
 const selectionPlan=renderedSelectionPlan(websiteUrl,profile,entries)
 const audit=await auditRenderedContent(websiteUrl,selectionPlan.entries.map(entry=>entry.url),options)
 for(const page of audit.pages)if(page.finalUrl&&new URL(page.finalUrl).origin!==new URL(selectionPlan.websiteUrl).origin){page.status="partial";page.blocked.push("Selected page redirected outside declared origin")}
 return{...audit,observed:audit.pages.filter(page=>page.status==="observed").length,selectionPlan,limitations:[...audit.limitations,"Profile/page roles and selection rationale are operator declarations, not independently verified market representativeness."]}
}
