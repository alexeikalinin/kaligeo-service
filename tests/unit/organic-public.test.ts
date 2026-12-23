import { it, expect } from "vitest"
import { NextRequest } from "next/server"
import { proxy } from "../../proxy"
import { GET } from "../../app/route"
import { paidAudit } from "../fixtures/paid-audit"
import { readerSummary } from "@/lib/report/reader-summary"
import { reportDelivery } from "@/lib/report/report-delivery"
const req = (path:string,method="GET") => new NextRequest("https://app.kaligeo.by"+path,{method,headers:{host:"app.kaligeo.by"}})
it("consolidates public URLs without sharing account tokens",async()=>{
 const root=await GET(req("/?utm_source=article"))
 expect(root.status).toBe(301)
 expect(root.headers.get("location")).toBe("https://kaligeo.by/?utm_source=article")
 expect(proxy(req("/blog/index.html?token=x&utm_source=a")).headers.get("location")).toBe("https://kaligeo.by/blog/?utm_source=a")
 expect(proxy(req("/blog/a.html","POST")).headers.has("location")).toBe(false)
 expect(proxy(req("/report/test")).headers.get("x-robots-tag")).toContain("noindex")
})
it("distinguishes unobserved citations from measured zero",()=>{
 const p=reportDelivery(paidAudit("STANDARD")).payload
 const read=(rate:number|null)=>{
  Object.assign(p.evidence,{citation:{platforms:[{platform:"PERPLEXITY",eligible:4,ownedAnswers:0,ownedCitationRate:rate}]}})
  return readerSummary("Flowers",[],[],p).indicators[2].value
 }
 expect(read(null)).toBe("Нет данных")
 expect(read(0)).toBe("0 из 4")
})
