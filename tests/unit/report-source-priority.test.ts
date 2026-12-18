import {afterEach,expect,it,vi} from "vitest"
vi.mock("ai",()=>({generateText:async()=>({text:"{}",finishReason:"stop"})}))
vi.mock("@/lib/models",()=>({getAdvancedAnalysisModel:()=>({})}))
vi.mock("@/lib/analysis/site-evidence",()=>({hasStructuredData:()=>false,findWikipedia:async()=>null}))
import {runWebsiteAnalysisAgent} from "@/lib/agents/website-analysis-agent"
afterEach(()=>vi.unstubAllGlobals())
it("keeps a service page beyond the initial links and the first 50 kB of catalog text",async()=>{
 const base="https://test.example/"
 const root=Array.from({length:18},(_,i)=>'<a href="/product-'+i+'">Товар</a>').join("")+'<a href="/repair/">Мастерская</a>'
 vi.stubGlobal("fetch",async(url:string)=>new Response(url===base?root+"x".repeat(200):url===base+"repair/"?"Диагностика устройства. ".repeat(20):"Каталог ".repeat(1000),{headers:{"content-type":"text/html"}}))
 const data=await runWebsiteAnalysisAgent(base)
 expect(data.sourceDocuments?.[1].url).toBe(base+"repair/")
 expect(data.sourceDocuments?.[1].text).toContain("Диагностика устройства")
})
