import { measuredSnapshot } from "@/tests/fixtures/measured-snapshot"
import { expect, it, vi } from "vitest"
const m=vi.hoisted(()=>({find:vi.fn(),send:vi.fn(),update:vi.fn()}))
vi.mock("@trigger.dev/sdk/v3",()=>({schedules:{task:(v:unknown)=>v}}))
vi.mock("resend",()=>({Resend:class{emails={send:m.send}}}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findMany:m.find,update:m.update}}}))
import { renewalReminder } from "@/trigger/renewal-reminder"
it("shows a real zero baseline in renewal dynamics and restricts the site's scope",async()=>{
 const base={id:"a",clientId:"c",clientEmail:"e",companyName:"Brand",websiteUrl:"https://brand.test",market:"ru",status:"COMPLETED",selectedPlatforms:["CHATGPT"],generatedQueries:["q"],analysisSnapshot:{entityMeasurementVersion:"e",methodologyVersion:"m",...measuredSnapshot()},createdAt:new Date("2026-11-01"),completedAt:new Date("2026-11-18"),subscriptionActiveUntil:new Date("2026-11-27"),subscriptionTier:"MONITOR_START"}
 m.find.mockResolvedValueOnce([base]).mockResolvedValueOnce([{...base,report:{overallScore:0}},{...base,id:"b",completedAt:new Date("2026-11-19"),report:{overallScore:10}},{...base,id:"other",websiteUrl:"https://other.test",report:{overallScore:90}}])
 await (renewalReminder as unknown as {run:()=>Promise<unknown>}).run()
 expect(m.find.mock.calls[1][0].where).toMatchObject({websiteUrl:base.websiteUrl,market:"ru",clientId:"c"})
 expect(m.send.mock.calls[0][0].html).toContain(">+10</p>")
})
