import { afterEach, expect, it, vi } from "vitest"
import { jobCode,jobLabel } from "@/lib/job-label"
import { notifyReviewReady } from "@/lib/questions/review-notification"
import { notifyAuditStarted, notifyAuditCompleted } from "@/lib/notify"
vi.mock("@/lib/prisma",()=>({prisma:{$executeRaw:vi.fn().mockResolvedValue(1)}}))
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
it("uses the same order number, Minsk time and scoped links at every step",async()=>{
 const id="c1234567890123456abc01234", createdAt=new Date("2026-12-17T23:12:00Z")
 expect(jobCode(id)).toBe("KG-ABC01234")
 expect(jobLabel(id,createdAt)).toContain("18.12.2026, 02:12")
 const messages:string[]=[]
 vi.stubEnv("ADMIN_TELEGRAM_BOT_TOKEN","test");vi.stubEnv("ADMIN_TELEGRAM_CHAT_ID","test");vi.stubEnv("ADMIN_EMAIL","")
 vi.stubGlobal("fetch",vi.fn(async(_url,init)=>{messages.push(JSON.parse(init.body).text);return Response.json({ok:true})}))
 const base={jobId:id,companyName:"A & B",tier:"BASIC",market:"by" as const,createdAt}
 await notifyAuditStarted(base)
 for(const stage of ["businessMap","questions","survey"] as const)await notifyReviewReady(id,stage,"hash","A","by",createdAt)
 await notifyAuditCompleted({...base,overallScore:0,clientEmail:"qa@example.com",reportUrl:"https://example.com/?token=secret"})
 expect(messages).toHaveLength(5)
 for(const m of messages){expect(m).toContain(jobLabel(id,createdAt));expect(m).not.toContain("token=")}
 expect(messages[0]).toContain("Оплата подтверждена")
 for(const m of messages.slice(1,3))expect(m).toContain("/admin/question-review?job="+id)
 expect(messages[3]).toContain("Опрос ИИ начался")
 expect(messages[4]).toContain("/admin/jobs/"+id+"/report")
})

it("keeps historical IDs with matching date suffixes distinct",()=>{
 expect(jobCode("client-a-2026-12-09")).not.toBe(jobCode("client-b-2026-12-09"))
})
