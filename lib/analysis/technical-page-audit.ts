import { robotsAllows } from "./domain-check"
import type { PublicPage } from "./public-page-fetch"
export interface TechnicalFinding {id:string;status:"pass"|"fail"|"unknown"|"info";severity:"high"|"medium"|"low";evidence:string;action:string}
export interface TechnicalPageAudit {url:string;finalUrl:string|null;checkedAt:string;httpStatus:number|null;findings:TechnicalFinding[]}
export function htmlAttributes(tag:string):Record<string,string>{
 const attrs:Record<string,string>={}
 for(const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))attrs[m[1].toLowerCase()]=m[2]??m[3]??m[4]
 return attrs
}
function noindexHeader(value:string):boolean{
 let applies=true
 for(const part of value.split(",")){
  let directive=part.trim().toLowerCase()
  const scope=/^([\w*-]+):\s*(.*)$/.exec(directive)
  if(scope){applies=["googlebot","*"].includes(scope[1]);directive=scope[2]}
  if(applies&&/^(?:noindex|none)$/.test(directive))return true
 }
 return false
}
export function inspectTechnicalPage(url:string,page:PublicPage|null,robots:{status:number;body:string}|null,checkedAt=new Date().toISOString()):TechnicalPageAudit{
 const findings:TechnicalFinding[]=[]
 const add=(id:string,status:TechnicalFinding["status"],severity:TechnicalFinding["severity"],evidence:string,action:string)=>findings.push({id,status,severity,evidence,action})
 if(!page){add("fetch","unknown","medium","HTTP-ответ не получен: сетевой сбой, ограничение доступа или небезопасный адрес.","Проверить доступ и повторить запрос.");return{url,finalUrl:null,checkedAt,httpStatus:null,findings}}
 add("http",page.status>=200&&page.status<300?"pass":"fail","high",`HTTP ${page.status}; ${page.redirects.length} redirects; ${[...page.redirects,page.url].join(" → ")}`,"Проверить целевой HTTP-статус. Наш ответ не доказывает доступ из сети AI-провайдера.")
 if(page.status<200||page.status>=300)return{url,finalUrl:page.url,checkedAt,httpStatus:page.status,findings}
 const contentType=page.headers["content-type"]??""
 if(!/text\/html|application\/xhtml\+xml/i.test(contentType)){add("html","unknown","low",`Content-Type: ${contentType||"не указан"}`,"Проверка HTML не выполнена.");return{url,finalUrl:page.url,checkedAt,httpStatus:page.status,findings}}
 const encoding=page.headers["content-encoding"]
 if(encoding&&encoding!=="identity"){add("encoding","unknown","low",`Content-Encoding: ${encoding}`,"HTML не проверен: требуется декодирование ответа.");return{url,finalUrl:page.url,checkedAt,httpStatus:page.status,findings}}
 const html=page.body
 const metas=[...html.matchAll(/<meta\b[^>]*>/gi)].map(m=>({raw:m[0],attrs:htmlAttributes(m[0])}))
 const noindex=metas.filter(m=>["robots","googlebot"].includes((m.attrs.name??"").toLowerCase())&&/(?:^|[\s,])(?:noindex|none)(?=$|[\s,])/i.test(m.attrs.content??""))
 const header=page.headers["x-robots-tag"]??""
 add("index-directives",noindex.length>0||noindexHeader(header)?"fail":"pass","high",`Googlebot scope. X-Robots-Tag: ${header||"отсутствует"}; ${noindex.map(m=>m.raw).join("; ")||"noindex в robots/googlebot meta не найден"}`,"Если страница должна индексироваться, проверить noindex. Отсутствие запрета не подтверждает индексирование.")
 const links=[...html.matchAll(/<link\b[^>]*>/gi)].map(m=>({raw:m[0],attrs:htmlAttributes(m[0])})).filter(m=>(m.attrs.rel??"").toLowerCase().split(/\s+/).includes("canonical"))
 const canonical=links.map(l=>{try{if(!l.attrs.href?.trim())return null;const u=new URL(l.attrs.href,page.url);return ["http:","https:"].includes(u.protocol)?u.href:null}catch{return null}})
 add("canonical",!links.length?"info":links.length>1||canonical.some(c=>!c)?"fail":"info","medium",links.map(l=>l.raw).join("; ")||"Canonical в HTML не найден.","Проверить единственность и целевой URL canonical. Внешний canonical не всегда ошибка; выбор canonical поиском не проверен.")
 const blocks=[...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
 let invalid=0
 for(const b of blocks){try{JSON.parse(b[1])}catch{invalid++}}
 add("json-ld",invalid?"fail":blocks.length?"pass":"info","low",`JSON-LD blocks: ${blocks.length}; invalid JSON: ${invalid}.`,"Проверить JSON-синтаксис и отдельно соответствие разметки содержимому. Здесь не выполнена полная Schema.org validation.")
 const title=/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]??""
 const h1=/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1]??""
 add("headings",title.trim()&&h1.trim()?"pass":"info","low",`title: ${title.slice(0,200)}; h1: ${h1.slice(0,200)}`,"Проверены исходные HTML-заголовки, не весь основной контент и не SSR.")
 const text=html.replace(/<(script|style|nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi,"").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim()
 add("content",text.length<200?"info":"pass","low",`Извлечено ${text.length} символов HTML-текста; фрагмент: ${text.slice(0,200)}`,"Короткий текст — повод проверки, не доказанная причина низкой видимости. JavaScript rendering не выполнен.")
 for(const agent of ["Googlebot","OAI-SearchBot","PerplexityBot"]){
  const known=!!robots&&([404,410].includes(robots.status)||robots.status===200&&!/<(?:html|!doctype)/i.test(robots.body))
  const allowed=known&&([404,410].includes(robots!.status)||robotsAllows(robots!.body,agent,new URL(page.url).pathname+new URL(page.url).search))
  add(`robots-${agent}`,!known?"unknown":allowed?"pass":"fail","medium",`${agent}; path ${new URL(page.url).pathname}; robots HTTP ${robots?.status??"unknown"}`,"Проверены директивы robots для пути; фактическое посещение, индексирование и цитирование не установлены.")
 }
 return{url,finalUrl:page.url,checkedAt,httpStatus:page.status,findings}
}
