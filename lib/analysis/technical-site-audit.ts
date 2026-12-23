import {robotsAllows} from "./domain-check"
import { fetchPublicPage, type PublicPage } from "./public-page-fetch"
import { htmlAttributes, inspectTechnicalPage, type TechnicalPageAudit } from "./technical-page-audit"
export interface TechnicalSiteAudit {version:"technical-site-v1";checkedAt:string;discovered:number;selected:number;omitted:number;pages:TechnicalPageAudit[];limitations:string[]}
export async function auditTechnicalSite(websiteUrl:string,maxPages=8):Promise<TechnicalSiteAudit>{
 if(!Number.isInteger(maxPages)||maxPages<1||maxPages>1000)throw new Error("Invalid crawl limit")
 const checkedAt=new Date().toISOString()
 let home:PublicPage|null=null
 try{home=await fetchPublicPage(websiteUrl)}catch{/* evidence remains unknown */}
 const seedUrl=new URL(home?.url??websiteUrl).href
 const origin=new URL(seedUrl).origin
 const candidates=new Set<string>([seedUrl])
 const add=(raw:string,base:string)=>{
  try{const u=new URL(raw.replace(/&amp;/g,"&"),base);u.hash="";if(!u.username&&!u.password&&!/\/(?:admin|api|my|report|billing|payment|account|reset|profile|callback|dashboard|private|auth|logout|cart|checkout|delete|unsubscribe)(?:[/.]|$)/i.test(decodeURIComponent(u.pathname))&&u.origin===origin&&!u.search&&!/\.(?:pdf|zip|png|jpe?g|svg|css|js)$/i.test(u.pathname))candidates.add(u.href)}catch{/* invalid link */}
 }
 if(home){
  // Markup-looking strings inside scripts/comments are not navigable page links.
  const markup=home.body.replace(/<!--[\s\S]*?-->|<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,"")
  for(const m of markup.matchAll(/<a\b[^>]*>/gi)){const href=htmlAttributes(m[0]).href;if(href)add(href,home.url)}
 }
 let sitemapStatus="unknown"
 try{
  const sitemap=await fetchPublicPage(`${origin}/sitemap.xml`)
  sitemapStatus=String(sitemap.status)
  // One urlset only. A sitemap index needs a separate bounded traversal.
  if(sitemap.status===200&&!/<sitemapindex\b/i.test(sitemap.body))for(const m of sitemap.body.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi))add(m[1].trim(),origin)
 }catch{/* discovery unavailable */}
 const urls=[...candidates].slice(0,maxPages)
 const robotCache=new Map<string,Promise<{status:number;body:string}|null>>()
 async function robotsFor(url:string){
  const root=new URL(url).origin
  if(!robotCache.has(root))robotCache.set(root,fetchPublicPage(`${root}/robots.txt`,256_000).then(r=>new URL(r.url).origin===root?{status:r.status,body:r.body}:null).catch(()=>null))
  return robotCache.get(root)!
 }
 const pages:TechnicalPageAudit[]=[]
 const deadline=Date.now()+150000
 // Sequential by design: bounded load on a customer site, no unbounded fan-out.
 for(const url of urls){
  let page:PublicPage|null=url===seedUrl?home:null
  if(Date.now()>deadline)break
  const rules=await robotsFor(url)
  if(url!==seedUrl&&rules&&([404,410].includes(rules.status)||(rules.status===200&&!rules.body.split("\n").some(l=>l.split("*").length>4)&&robotsAllows(rules.body,"KaliGEO-TechnicalAudit",new URL(url).pathname))))try{page=await fetchPublicPage(url,1000000,{allowedOrigin:origin})}catch{/* unknown */}
  pages.push(inspectTechnicalPage(url,page,page?await robotsFor(page.url):null,checkedAt))
 }
 return {version:"technical-site-v1",checkedAt,discovered:candidates.size,selected:pages.length,omitted:candidates.size-pages.length,pages,
  limitations:[`Ограниченная выборка страниц: ${pages.length}/${candidates.size}; sitemap.xml HTTP ${sitemapStatus}. Индексы sitemap и полный граф ссылок не обходились.`,"Проверка из сети KaliGEO с собственным User-Agent; доступ реальных ботов не установлен. JavaScript rendering, фактическое индексирование и полнота Schema.org не проверены. Ответы ограничены 1 MB и декодируются как UTF-8."]}
}
export function technicalAuditNotes(snapshot:unknown):string[]{
 const audit=(snapshot as {technicalAudit?:TechnicalSiteAudit}|null)?.technicalAudit
 if(audit?.version!=="technical-site-v1")return[]
 return [`Технический аудит ${audit.checkedAt}: проверено ${audit.selected}/${audit.discovered} найденных URL; пропущено ${audit.omitted}.`,...audit.limitations,
  ...audit.pages.flatMap(page=>page.findings.filter(f=>f.status!=="pass").map(f=>`${page.url} (${page.checkedAt}) · ${f.id}: ${f.status}. ${f.evidence} Действие: ${f.action}`))]
}
