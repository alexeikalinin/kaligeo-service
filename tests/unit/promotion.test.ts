import {it,expect,vi} from "vitest"
import {readFileSync,writeFileSync} from "node:fs"
import React from "react"
import {renderToStaticMarkup} from "react-dom/server"
import {PGlite} from "@electric-sql/pglite"
import {keyFor,parseEntry,score} from "@/lib/promotion"
import Promotion from "@/app/admin/(protected)/promotion/page"
import {Journal} from "@/app/admin/(protected)/promotion/journal"
import drafts from "@/app/admin/(protected)/promotion/drafts.json"

const auth=vi.hoisted(()=>({ok:true}))
vi.mock("next/headers",()=>({cookies:async()=>new Map()}))
vi.mock("next/navigation",()=>({redirect:(path:string)=>{throw Error(path)}}))
vi.mock("@/lib/admin-auth",()=>({matchesAdminSession:()=>auth.ok}))
vi.mock("@/lib/prisma",()=>({prisma:{
 $queryRaw:async()=>[],
 $executeRaw:async(strings:TemplateStringsArray,...values:unknown[])=>
 (await db.query(strings.reduce((sql,x,i)=>sql+"$"+i+x),values)).affectedRows
}}))
vi.stubGlobal("React",React)
const db=new PGlite()
it("matches pages, ignores tracking, distinguishes missing snapshots",()=>{
 expect(keyFor("https://www.Example.org/a/?utm_source=x#y")).toBe(keyFor("http://example.org/a"))
 expect(keyFor("https://example.org/a?id=2")).not.toBe(keyFor("https://example.org/a"))
 expect(score(undefined,"https://example.org")).toBe("—")
 expect(score({slot:"",measured:"",systems:{PERPLEXITY:[0,240]},citationPages:{}},"https://example.org")).toBe("0 / 240")
})
it("checks permissions and validates publication, stores history and prevents duplicates",async()=>{
 await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;'+readFileSync("scripts/experiment/promotion.sql","utf8"))
 const page=await Promotion({searchParams:Promise.resolve({})})
 const save=page.props.save
 const f=new FormData()
 for(const [k,v] of Object.entries(drafts[2].payload))f.set(k,v)
 f.set("id","draft-2")
 f.set("stage","Опубликовано")
 expect(()=>parseEntry(f,"2026-12-24")).toThrow()
 f.set("date","2026-12-23")
 f.set("target","https://kaligeo.by.example.org")
 expect(()=>parseEntry(f,"2026-12-24")).toThrow()
 f.delete("target")
 auth.ok=false
 await expect(save(f)).rejects.toThrow("/admin/login")
 await expect(Promotion({searchParams:Promise.resolve({})})).rejects.toThrow("/admin/login")
 auth.ok=true
 await expect(save(f)).rejects.toThrow("result=saved")
 f.set("id","other")
 await expect(save(f)).rejects.toThrow("conflict")
 f.set("id","draft-2")
 f.set("revision","1")
 f.set("note","changed")
 await expect(save(f)).rejects.toThrow("result=saved")
 await expect(save(f)).rejects.toThrow("conflict")
 const row=await db.query<{revision:number,history:unknown[]}>('SELECT * FROM "KaliGeoPromotion"')
 expect(row.rows[0].revision).toBe(2)
 expect(row.rows[0].history).toHaveLength(2)
 await db.close()
},30000)
it("renders a read-only preview",()=>{
 const dir=process.env.PROMO_PREVIEW
 const periods=dir?[JSON.parse(readFileSync(dir+"/work/base.json","utf8"))]:[]
 const html=renderToStaticMarkup(React.createElement(Journal,{rows:drafts,today:"2026-12-24",periods}))
 expect(html).toContain("Предпросмотр")
 if(dir){
  expect(html).toContain("29 / 240")
  writeFileSync(dir+"/internal/journal.html",'<meta charset=utf-8><meta name="viewport" content="width=device-width, initial-scale=1"><title>KaliGEO · Журнал</title><body style="background:#fafaf7">'+html.replace('href="/admin/experiment"','href="../index.html"').replace("← Эксперимент KaliGEO","← Материалы").replaceAll("<form>","<form onsubmit='return false'>"))
 }
})
