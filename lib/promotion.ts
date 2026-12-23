import {createHash} from "node:crypto"

export const stages = ["Черновик","На согласовании","Отправлено","В работе","Опубликовано","Отказ","Архив"] as const
export const slots = ["2026-12-23","2027-01-22","2027-02-22","2027-03-22"]
export type Entry = Record<"title"|"contact"|"url"|"target"|"date"|"next"|"note"|"stage",string>
export type Row = {id:string,revision:number,payload:Entry,history:{at:string,data:Entry}[]}
export type Period = {slot:string, measured:string, systems:Record<string,number[]>,citationPages?:Record<string,number>}
export function keyFor(raw:string){
  const u=new URL(raw)
  if(!/^https?:\/\//.test(raw)||u.username||u.password||u.port) throw Error("url")
  const query=u.search.slice(1).split("&").filter(x=>x&&!/^(utm_[^=]+|gclid|fbclid|yclid)=/i.test(x)).join("&")
  return createHash("sha256").update(u.hostname.replace(/^www\./,"").replace(/\.$/,"")+u.pathname.replace(/\/+$/,"")+(query?"?"+query:"")).digest("hex")
}
export function parseEntry(form:FormData,today:string){
  const read=(k:string,max=500)=>{
    const value=String(form.get(k)??"").trim()
    if(value.length>max) throw Error("length")
    return value
  }
  const data:Entry={title:read("title",160),contact:read("contact"),stage:read("stage"),url:read("url",1500),target:read("target",1500),date:read("date"),next:read("next"),note:read("note",2000)}
  if(!data.title||!stages.some(s=>s===data.stage)) throw Error("fields")
  for(const d of [data.date,data.next]) if(d&&(!/^\d{4}-\d\d-\d\d$/.test(d)||new Date(d).toISOString().slice(0,10)!==d)) throw Error("date")
  if(data.stage==="Опубликовано"&&(!data.url||!data.date)||data.date>today||data.date&&!data.url) throw Error("publication")
  if(data.target){
    keyFor(data.target)
    if(!/(^|\.)kaligeo\.by$/.test(new URL(data.target).hostname)) throw Error("target")
  }
  return {data,key:data.url?keyFor(data.url):null}
}
export function score(p:Period|undefined,url:string){
  const n=p?.systems.PERPLEXITY?.[1]
  if(!url||!n||!p?.citationPages)return "—"
  return (p.citationPages[keyFor(url)]??0)+" / "+n
}
