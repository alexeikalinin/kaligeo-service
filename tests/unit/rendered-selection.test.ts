import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { expect,it,vi,afterEach } from "vitest"
import { auditRenderedSelection,renderedSelectionPlan,renderedAuditNotes,type RenderRuntime } from "@/lib/analysis/rendered-content-audit"
const entry={url:"https://brand.test/service",pageType:"service" as const,rationale:"Основная услуга утверждённого бизнеса"}
it("binds operator rationale/profile and normalized URL without claiming market validation",()=>{
 const plan=renderedSelectionPlan("https://brand.test/","local-service",[entry])
 expect(plan.claim).toBe("operator-selected-not-market-validated")
 expect(plan.hash).toBe(renderedSelectionPlan("https://brand.test/","local-service",[entry]).hash)
 expect(plan.hash).not.toBe(renderedSelectionPlan("https://brand.test/","local-service",[{...entry,rationale:"Другая явно выбранная страница услуги"}]).hash)
 for(const item of [{...entry,url:"https://other.test/"},{...entry,url:"https://brand.test/service?token=x"},{...entry,rationale:""}])expect(()=>renderedSelectionPlan("https://brand.test/","local-service",[item])).toThrow()
 expect(()=>renderedSelectionPlan("https://brand.test/","local-service",[entry,entry])).toThrow()
})
it.runIf(!!process.env.GEO_RENDERER_TEST_RUNTIME)("compares real browser source/DOM for three declared business/page profiles",async()=>{
 const runtime=createRequire(import.meta.url)(process.env.GEO_RENDERER_TEST_RUNTIME!) as RenderRuntime
 const cases=[{profile:"local-service" as const,file:"local-service",path:"service",pageType:"service" as const,text:"Диагностика"},{profile:"retailer" as const,file:"retailer",path:"product",pageType:"product" as const,text:"ДругойБренд"},{profile:"b2b-product" as const,file:"b2b-product",path:"product",pageType:"product" as const,text:"управления производством"}]
 for(const sample of cases){
  const body=readFileSync(`tests/fixtures/rendered/${sample.file}.html`,"utf8")
  const audit=await auditRenderedSelection("https://brand.test/",sample.profile,[{url:`https://brand.test/${sample.path}`,pageType:sample.pageType,rationale:"Оператор выбрал основной тип страницы для проверки"}],{runtime,fetchPage:async url=>({url,status:200,body,headers:{"content-type":"text/html"},redirects:[]})})
  expect(audit.pages[0].status).toBe("observed")
  expect(audit.pages[0].rendered?.text).toContain(sample.text)
  expect(audit.pages[0].sourceHash).toMatch(/^[a-f0-9]{64}$/)
  expect(audit.selectionPlan?.profile).toBe(sample.profile)
  if(sample.profile==="retailer"){expect(audit.pages[0].source?.text).not.toContain(sample.text);expect(audit.pages[0].changes.map(change=>change.field)).toContain("textCharacters")}
  else expect(audit.pages[0].source?.text).toContain(sample.text)
 }
},40000)

afterEach(()=>vi.unstubAllEnvs())
it("rejects changed selection provenance at read time and never infers roles for old captures",async()=>{
 vi.stubEnv("GEO_RENDERER_MODULE","")
 const audit=await auditRenderedSelection("https://brand.test/","local-service",[entry])
 expect(renderedAuditNotes({renderedContentAudit:audit}).join(" ")).toContain("local-service")
 const old={...audit,selectionPlan:undefined}
 expect(renderedAuditNotes({renderedContentAudit:old}).join(" ")).toContain("роли выбранных страниц не сохранены")
 audit.selectionPlan!.entries[0].rationale="Изменённый выбор после capture"
 expect(renderedAuditNotes({renderedContentAudit:audit})).toEqual([expect.stringContaining("N/A")])
})
