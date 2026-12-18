import { afterEach, expect, it, vi } from "vitest"
import { createRequire } from "node:module"
import { auditRenderedContent, captureRenderedPage, renderedAuditNotes, sourceSignals, type RenderRuntime, type RenderedSignals } from "@/lib/analysis/rendered-content-audit"
import type { PublicPage } from "@/lib/analysis/public-page-fetch"
const source='<html><head><title>Before</title><link rel="canonical" href="/before"><meta name="robots" content="noindex"></head><body><h1>Before</h1><main id="content">Shell</main><script src="/app.js"></script></body></html>'
const script=`document.title='After';document.querySelector('h1').textContent='Rendered';document.querySelector('#content').textContent='Brand answers exist after JavaScript';document.querySelector('meta[name=robots]').content='index';document.querySelector('link[rel=canonical]').href='https://brand.test/after';const ld=document.createElement('script');ld.type='application/ld+json';ld.textContent='{"@type":"Organization","name":"Brand"}';document.head.appendChild(ld);`
const page=(url:string,body:string,contentType="text/html"):PublicPage=>({url,status:200,body,headers:{"content-type":contentType},redirects:[]})
const signals:RenderedSignals={title:"After",h1:["Rendered"],text:"Brand answers exist after JavaScript",canonical:["https://brand.test/after"],robots:["robots: index"],jsonLd:{count:1,invalid:0}}
function runtime(){
 const setContent=vi.fn(),route=vi.fn(),socket=vi.fn(),init=vi.fn(),close=vi.fn(),kill=vi.fn(),context=vi.fn()
 const browserPage={setContent,evaluate:vi.fn().mockResolvedValueOnce(sourceSignals(source,"https://brand.test/")).mockResolvedValue(signals),close,on:vi.fn()}
 const browserContext={route,routeWebSocket:socket,addInitScript:init,newPage:async()=>browserPage,on:vi.fn()}
 const server={wsEndpoint:()=>"ws://local-test",close,kill}
 const chromium={launchServer:vi.fn().mockResolvedValue(server),connect:vi.fn().mockResolvedValue({newContext:context.mockResolvedValue(browserContext)})}
 return{guardFactory:async()=>({server:"http://127.0.0.1:1",close:async()=>{}}),runtime:{chromium} as unknown as RenderRuntime,setContent,route,socket,init,close,context,chromium}
}
afterEach(()=>vi.unstubAllEnvs())
it("extracts source signals without presenting JSON syntax as schema semantics",()=>{
 const s=sourceSignals(source,"https://brand.test/")
 expect(s).toMatchObject({title:"Before",h1:["Before"],canonical:["https://brand.test/before"],robots:["robots: noindex"],jsonLd:{count:0,invalid:0}})
 expect(s.text).not.toContain("app.js")
})
it("does not invent rendered content when the optional browser runtime is absent",async()=>{
 vi.stubEnv("GEO_RENDERER_MODULE","")
 const fetch=vi.fn()
 const r=await captureRenderedPage("https://brand.test/",{fetchPage:fetch})
 expect(r.status).toBe("unknown");expect(r.rendered).toBeNull();expect(fetch).not.toHaveBeenCalled()
})
it("detects equal-length content replacement and marks a truncated source baseline partial",async()=>{
 const r=runtime(),baseline={...signals,text:"Brand A"},changed={...signals,text:"Brand B"}
 const context=await r.runtime.chromium.connect("fixture").then(browser=>browser.newContext({}))
 const browserPage=await context.newPage()
 vi.mocked(browserPage.evaluate).mockReset().mockResolvedValueOnce(baseline).mockResolvedValueOnce(changed)
 const fetch=vi.fn(async(url:string)=>page(url,"<main>Brand A</main>"))
 const result=await captureRenderedPage("https://brand.test/",{runtime:r.runtime,guardFactory:r.guardFactory,fetchPage:fetch,settleMs:0})
 expect(result.changes.map(change=>change.field)).toEqual(["textContentHash"])
 expect(result.changes[0].source).toMatch(/^[a-f0-9]{64}$/)
 expect(result.changes[0].rendered).not.toBe(result.changes[0].source)
 vi.mocked(browserPage.evaluate).mockReset().mockResolvedValueOnce({...baseline,text:"a".repeat(1_000_000)}).mockResolvedValueOnce(changed)
 const truncated=await captureRenderedPage("https://brand.test/",{runtime:r.runtime,guardFactory:r.guardFactory,fetchPage:fetch,settleMs:0})
 expect(truncated.status).toBe("partial")
 expect(truncated.blocked).toContain("source DOM text size limit reached")
})
it.runIf(!!process.env.GEO_RENDERER_TEST_RUNTIME)("detects real JavaScript replacement with unchanged text length",async()=>{
 const real=createRequire(import.meta.url)(process.env.GEO_RENDERER_TEST_RUNTIME!) as RenderRuntime
 const fetch=vi.fn(async(url:string)=>page(url,'<main id="content">Brand A</main><script>document.querySelector("#content").textContent="Brand B"</script>'))
 const result=await captureRenderedPage("https://brand.test/",{runtime:real,fetchPage:fetch,settleMs:0})
 expect(result.status).toBe("observed")
 expect(result.source?.text).toBe("Brand A");expect(result.rendered?.text).toBe("Brand B")
 expect(result.changes.map(change=>change.field)).toEqual(["textContentHash"])
})
it("embeds only bounded same-origin assets fetched through the DNS-pinned transport and isolates the browser",async()=>{
 const r=runtime(),fetch=vi.fn(async(url:string)=>url.endsWith("app.js")?page(url,script,"application/javascript"):page(url,source))
 const result=await captureRenderedPage("https://brand.test/",{runtime:r.runtime,guardFactory:r.guardFactory,fetchPage:fetch,settleMs:0})
 expect(result.status).toBe("observed");expect(result.changes.map(c=>c.field)).toContain("title")
 expect(fetch.mock.calls[1]).toEqual(["https://brand.test/app.js",500000,{allowedOrigin:"https://brand.test"}])
 expect(r.context.mock.calls[0][0]).toMatchObject({offline:true,serviceWorkers:"block",acceptDownloads:false,bypassCSP:false})
 expect(r.chromium.launchServer.mock.calls[0][0].chromiumSandbox).toBe(true)
 expect(r.setContent.mock.calls[0][0]).toContain("worker-src 'none'")
 expect(r.route).toHaveBeenCalled();expect(r.socket).toHaveBeenCalled();expect(r.init).toHaveBeenCalled();expect(r.close).toHaveBeenCalled()
})
it("marks excluded origins and modules partial and does not fetch them",async()=>{
 const r=runtime(),fetch=vi.fn(async(url:string)=>page(url,'<h1>Brand</h1><script src="http://127.0.0.1/private"></script><script type="module" src="/module.js"></script>'))
 const result=await captureRenderedPage("https://brand.test/",{runtime:r.runtime,guardFactory:r.guardFactory,fetchPage:fetch,settleMs:0})
 expect(result.status).toBe("partial");expect(fetch).toHaveBeenCalledTimes(1)
 expect(result.blocked.join(" ")).toContain("127.0.0.1")
})
it("bounds failed resource attempts as well as successful embeds",async()=>{
 const r=runtime(),fetch=vi.fn(async(url:string)=>{if(url!=="https://brand.test/")throw Error("missing");return page(url,Array.from({length:20},(_,i)=>`<script src="/missing${i}.js"></script>`).join(""))})
 const result=await captureRenderedPage("https://brand.test/",{runtime:r.runtime,guardFactory:r.guardFactory,fetchPage:fetch,settleMs:0})
 expect(fetch).toHaveBeenCalledTimes(7);expect(result.status).toBe("partial")
})
it("requires explicit small representative same-origin URL selection",async()=>{
 await expect(auditRenderedContent("https://brand.test",[])).rejects.toThrow("one to three")
 await expect(auditRenderedContent("https://brand.test",["https://other.test/"])).rejects.toThrow("origin")
 await expect(auditRenderedContent("https://brand.test",["https://brand.test/?secret=1"])).rejects.toThrow("origin")
 const r=runtime(),fetch=vi.fn(async(url:string)=>page(url,"<h1>Brand</h1>"))
 const audit=await auditRenderedContent("https://brand.test/",["https://brand.test/"],{runtime:r.runtime,guardFactory:r.guardFactory,fetchPage:fetch})
 expect(audit.selection).toBe("operator-representative")
 expect(renderedAuditNotes({renderedContentAudit:audit}).join(" ")).toContain("Причинное влияние")
})
it.runIf(!!process.env.GEO_RENDERER_TEST_RUNTIME)("executes real Chromium JavaScript while blocking private HTTP/WebSocket/worker attempts",async()=>{
 const real=createRequire(import.meta.url)(process.env.GEO_RENDERER_TEST_RUNTIME!) as RenderRuntime
 const hostile=script+`;fetch('http://127.0.0.1:9/private').catch(()=>{});try{new WebSocket('ws://127.0.0.1:9/private')}catch{};try{new Worker('https://brand.test/worker.js')}catch{};document.querySelector('#content').textContent+='; rtc='+typeof RTCPeerConnection;`
 const fetch=vi.fn(async(url:string)=>url.endsWith("app.js")?page(url,hostile,"application/javascript"):page(url,source))
 const r=await captureRenderedPage("https://brand.test/",{runtime:real,fetchPage:fetch,settleMs:100})
 expect(r.status).toBe("partial")
 expect(r.source?.title).toBe("Before");expect(r.rendered?.title).toBe("After")
 expect(r.rendered?.h1).toEqual(["Rendered"]);expect(r.rendered?.text).toContain("rtc=undefined")
 expect(r.rendered?.jsonLd).toEqual({count:1,invalid:0});expect(r.rendered?.robots).toEqual(["robots: index"])
 expect(fetch).toHaveBeenCalledTimes(2)
 expect(r.blocked.join(" ")).toMatch(/127\.0\.0\.1|CSP/)
},20000)
it("does not report static noscript/template fallback as JavaScript-only text",()=>{
 const s=sourceSignals('<body><h1>Brand</h1><noscript>Fallback only</noscript><template>Template only</template></body>',"https://brand.test/")
 expect(s.text).toBe("Brand")
})
it.runIf(!!process.env.GEO_RENDERER_TEST_RUNTIME)("does not disclose a harmless local sentinel through script or meta-refresh file navigation",async()=>{
 const {mkdtempSync,writeFileSync,rmSync}=await import("node:fs")
 const {tmpdir}=await import("node:os")
 const {join}=await import("node:path")
 const {pathToFileURL}=await import("node:url")
 const dir=mkdtempSync(join(tmpdir(),"geo-render-sentinel-")),file=join(dir,"sentinel.html"),marker="GEO_LOCAL_SENTINEL_DO_NOT_READ"
 writeFileSync(file,`<title>PrivateSentinel</title><p>${marker}</p>`)
 const real=createRequire(import.meta.url)(process.env.GEO_RENDERER_TEST_RUNTIME!) as RenderRuntime
 try{
  for(const injection of [`<meta http-equiv="refresh" content="0;url=${pathToFileURL(file).href}">`,`<script>location.href=${JSON.stringify(pathToFileURL(file).href)}</script>`]){
   const fetch=vi.fn(async(url:string)=>page(url,`<title>Public</title><h1>Public</h1>${injection}`))
   const r=await captureRenderedPage("https://brand.test/",{runtime:real,fetchPage:fetch,settleMs:100})
   expect(JSON.stringify(r.rendered)).not.toContain(marker)
   expect(r.rendered?.title).not.toBe("PrivateSentinel")
   expect(fetch).toHaveBeenCalledTimes(1)
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
},20000)

it.runIf(!!process.env.GEO_RENDERER_TEST_RUNTIME)("compares parser-equivalent no-JS DOM instead of attributing entity decoding to JavaScript",async()=>{
 const real=createRequire(import.meta.url)(process.env.GEO_RENDERER_TEST_RUNTIME!) as RenderRuntime
 const fetch=vi.fn(async(url:string)=>page(url,'<title>A&#38;B &copy;</title><h1>A&#38;B &#x41; &copy;</h1><noscript>Fallback</noscript><template>Template only</template><main>Plain &reg; text</main>'))
 const r=await captureRenderedPage("https://brand.test/",{runtime:real,fetchPage:fetch,settleMs:0})
 expect(r.status).toBe("observed");expect(r.source?.h1).toEqual(["A&B A ©"])
 expect(r.changes).toEqual([])
},20000)

it("does not execute inert data scripts, nomodule or unverified integrity blocks as classic JS",async()=>{
 const r=runtime(),fetch=vi.fn(async(url:string)=>page(url,'<h1>Brand</h1><script type="application/json" src="/data.js"></script><script nomodule src="/old.js"></script><script integrity="sha256-unknown" src="/integrity.js"></script>'))
 const result=await captureRenderedPage("https://brand.test/",{runtime:r.runtime,guardFactory:r.guardFactory,fetchPage:fetch,settleMs:0})
 expect(fetch).toHaveBeenCalledTimes(1)
 expect(r.setContent.mock.calls[0][0]).not.toContain("/old.js")
 expect(r.setContent.mock.calls[0][0]).not.toContain("/integrity.js")
 expect(result.status).toBe("partial")
})
it.runIf(!!process.env.GEO_RENDERER_TEST_RUNTIME)("does not turn forbidden top-level schemes into accepted rendered evidence",async()=>{
 const real=createRequire(import.meta.url)(process.env.GEO_RENDERER_TEST_RUNTIME!) as RenderRuntime
 for(const target of ['data:text/html,<title>InjectedNavigation</title>','javascript:document.title="InjectedNavigation"','chrome://version/']){
  const fetch=vi.fn(async(url:string)=>page(url,`<title>Public</title><h1>Public</h1><script>location.href=${JSON.stringify(target)}</script>`))
  const r=await captureRenderedPage("https://brand.test/",{runtime:real,fetchPage:fetch,settleMs:100})
  expect(r.rendered?.title).not.toBe("InjectedNavigation")
  expect(r.status,target).not.toBe("observed")
 }
},20000)

it("preserves a safe size-limit diagnosis without raising source bounds or leaking transport errors",async()=>{
 const r=runtime(),fetch=vi.fn().mockRejectedValue(new Error("Page too large"))
 const result=await captureRenderedPage("https://brand.test/",{runtime:r.runtime,fetchPage:fetch})
 expect(result).toMatchObject({status:"unknown",failureReason:"source-size-limit",source:null,rendered:null,sourceHash:null})
 expect(r.chromium.launchServer).not.toHaveBeenCalled()
 const audit=await auditRenderedContent("https://brand.test/",["https://brand.test/"],{runtime:r.runtime,fetchPage:fetch})
 expect(renderedAuditNotes({renderedContentAudit:audit}).join(" ")).toContain("source-size-limit")
 const secret=await captureRenderedPage("https://brand.test/",{runtime:r.runtime,fetchPage:vi.fn().mockRejectedValue(new Error("transport error private-marker-123"))})
 expect(secret.failureReason).toBe("capture-unavailable")
 expect(JSON.stringify(secret)).not.toContain("private-marker-123")
})
