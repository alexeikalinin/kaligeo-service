import { afterEach, beforeEach, expect, it, vi } from "vitest"
const m=vi.hoisted(()=>({load:vi.fn(),save:vi.fn(),audit:vi.fn(),selection:vi.fn()}))
vi.mock("@trigger.dev/sdk/v3",()=>({task:(value:unknown)=>value}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUniqueOrThrow:m.load},$executeRaw:m.save}}))
vi.mock("@/lib/analysis/rendered-content-audit",()=>({auditRenderedContent:m.audit,auditRenderedSelection:m.selection}))
import { renderedContentAuditTask } from "@/trigger/technical-audit"
const run=(payload:unknown)=>(renderedContentAuditTask as unknown as {run:(value:unknown)=>Promise<unknown>}).run(payload)
beforeEach(()=>{vi.resetAllMocks();m.load.mockResolvedValue({websiteUrl:"https://brand.test/"});m.save.mockResolvedValue(1);m.audit.mockResolvedValue({version:"rendered-content-v1",selected:1,observed:0,pages:[]})})
afterEach(()=>vi.unstubAllEnvs())
it("requires an explicit operator flag before reading or rendering a site",async()=>{
 vi.stubEnv("RENDERED_CONTENT_AUDIT_ENABLED","false")
 await expect(run({jobId:"j",urls:["https://brand.test/"]})).rejects.toThrow("operator flag")
 expect(m.audit).not.toHaveBeenCalled();expect(m.load).not.toHaveBeenCalled()
})
it("binds the selected URLs to the job's website and saves the separate audit with a website CAS",async()=>{
 vi.stubEnv("RENDERED_CONTENT_AUDIT_ENABLED","true")
 await run({jobId:"j",urls:["https://brand.test/"]})
 expect(m.audit).toHaveBeenCalledWith("https://brand.test/",["https://brand.test/"])
 expect(m.save.mock.calls[0][0].join(" ")).toContain('AND "websiteUrl"=')
 expect(m.save.mock.calls[0]).toContain("https://brand.test/")
 expect(JSON.stringify(m.save.mock.calls)).toContain("renderedContentAudit")
})
it("does not attach results after the audited website changes",async()=>{
 vi.stubEnv("RENDERED_CONTENT_AUDIT_ENABLED","true");m.save.mockResolvedValue(0)
 await expect(run({jobId:"j",urls:["https://brand.test/"]})).rejects.toThrow("website changed")
})

it("passes explicit operator profile/roles and rejects a different URL list before capturing",async()=>{
 vi.stubEnv("RENDERED_CONTENT_AUDIT_ENABLED","true")
 const selection={profile:"local-service",entries:[{url:"https://brand.test/",pageType:"service",rationale:"Основная услуга компании для проверки"}]}
 m.selection.mockResolvedValue({version:"rendered-content-v1",selected:1,observed:1,pages:[],selectionPlan:{hash:"selection-hash"}})
 await run({jobId:"j",urls:["https://brand.test/"],selection})
 expect(m.selection).toHaveBeenCalledWith("https://brand.test/","local-service",selection.entries)
 expect(JSON.stringify(m.save.mock.calls)).toContain("selection-hash")
 await expect(run({jobId:"j",urls:["https://brand.test/other"],selection})).rejects.toThrow("Selection URLs differ")
 expect(m.selection).toHaveBeenCalledTimes(1)
})
