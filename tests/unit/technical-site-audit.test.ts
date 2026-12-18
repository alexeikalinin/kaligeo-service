import { beforeEach, expect, it, vi } from "vitest"
const mocked=vi.hoisted(()=>({fetch:vi.fn()}))
vi.mock("@/lib/analysis/public-page-fetch",()=>({fetchPublicPage:mocked.fetch}))
import { auditTechnicalSite } from "@/lib/analysis/technical-site-audit"
beforeEach(()=>vi.clearAllMocks())
it("discovers only scoped links and bounds page count with explicit coverage",async()=>{
 mocked.fetch.mockImplementation(async(url:string)=>({url,status:200,headers:{"content-type":"text/html"},redirects:[],body:url.endsWith("sitemap.xml")?"<urlset><loc>https://brand.test/product</loc></urlset>":url.endsWith("robots.txt")?"User-agent: *\nAllow: /":'<a href="/service">Service</a><a href="https://external.test/">External</a><a href="/private?q=1">Query</a>'}))
 const a=await auditTechnicalSite("https://brand.test/",2)
 expect(a.discovered).toBe(3);expect(a.selected).toBe(2);expect(a.omitted).toBe(1)
 expect(mocked.fetch.mock.calls.map(c=>c[0])).not.toContain("https://external.test/")
 expect(a.pages.every(p=>p.checkedAt===a.checkedAt)).toBe(true)
})
it("preserves an unavailable homepage in coverage instead of fabricating a successful crawl",async()=>{
 mocked.fetch.mockRejectedValue(new Error("offline"))
 const a=await auditTechnicalSite("https://brand.test/")
 expect(a.selected).toBe(1);expect(a.pages[0].httpStatus).toBeNull()
 expect(a.pages[0].findings[0].status).toBe("unknown")
})

it("does not invent broken pages from anchor strings in scripts or comments",async()=>{
 mocked.fetch.mockImplementation(async(url:string)=>({url,status:200,headers:{"content-type":"text/html"},redirects:[],body:url.endsWith("sitemap.xml")?"<urlset/>":url.endsWith("robots.txt")?"User-agent: *\nAllow: /":`<script>const message = "<a href=\\'http://support.example.test/help/\\'>Help</a>";</script><!-- <a href="/old">Old</a> --><textarea><a href="/example">Example</a></textarea><a href="/service">Service</a>`}))
 const audit=await auditTechnicalSite("https://brand.test/")
 expect(audit.pages.map(page=>page.url)).toEqual(["https://brand.test/","https://brand.test/service"])
 expect(audit.discovered).toBe(2)
 expect(mocked.fetch.mock.calls.map(call=>call[0]).some(url=>url.includes("support.example.test")||url.includes("/old")||url.includes("/example"))).toBe(false)
})
