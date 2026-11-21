import { expect, it } from "vitest"
import { inspectTechnicalPage } from "@/lib/analysis/technical-page-audit"
import type { PublicPage } from "@/lib/analysis/public-page-fetch"
const page=(body:string,headers:Record<string,string>={}):PublicPage=>({url:"https://brand.test/service",status:200,body,headers:{"content-type":"text/html",...headers},redirects:[]})
const robots={status:200,body:"User-agent: *\nDisallow: /private"}
it("preserves URL, timestamp and concrete directive evidence",()=>{
 const p=inspectTechnicalPage("https://brand.test/service",page('<meta content="noindex,follow" name="robots"><title>Test</title><h1>Service</h1>'),robots,"2026-11-20T00:00:00Z")
 expect(p.checkedAt).toBe("2026-11-20T00:00:00Z")
 expect(p.findings.find(f=>f.id==="index-directives")).toMatchObject({status:"fail",severity:"high"})
 expect(p.findings.find(f=>f.id==="robots-Googlebot")?.status).toBe("pass")
})
it("does not transfer another agent's header prohibition to Googlebot",()=>{
 expect(inspectTechnicalPage("u",page("",{"x-robots-tag":"OtherBot: noindex"}),robots).findings.find(f=>f.id==="index-directives")?.status).toBe("pass")
 expect(inspectTechnicalPage("u",page("",{"x-robots-tag":"googlebot: noindex"}),robots).findings.find(f=>f.id==="index-directives")?.status).toBe("fail")
})
it("does not call missing canonical or short HTML a critical visibility defect",()=>{
 const findings=inspectTechnicalPage("u",page("Short"),{status:404,body:""}).findings
 expect(findings.find(f=>f.id==="canonical")?.status).toBe("info")
 expect(findings.find(f=>f.id==="content")?.status).toBe("info")
 expect(findings.find(f=>f.id==="robots-Googlebot")?.status).toBe("pass")
})
it("identifies invalid JSON and conflicting/invalid canonical syntax",()=>{
 const html='<script type="application/ld+json">bad</script><link rel="canonical"><link rel="canonical" href="/other">'
 const findings=inspectTechnicalPage("u",page(html),robots).findings
 expect(findings.find(f=>f.id==="json-ld")?.status).toBe("fail")
 expect(findings.find(f=>f.id==="canonical")?.status).toBe("fail")
})
it("keeps fetch errors, inaccessible robots and compressed pages unknown",()=>{
 expect(inspectTechnicalPage("https://brand.test",null,null).findings[0].status).toBe("unknown")
 expect(inspectTechnicalPage("u",page(""),{status:503,body:""}).findings.find(f=>f.id==="robots-Googlebot")?.status).toBe("unknown")
 expect(inspectTechnicalPage("u",page("",{"content-encoding":"gzip"}),robots).findings.find(f=>f.id==="encoding")?.status).toBe("unknown")
})
