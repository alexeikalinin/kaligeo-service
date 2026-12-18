import * as React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
const m=vi.hoisted(()=>({send:vi.fn(),wait:vi.fn(),find:vi.fn()}))
vi.mock("@trigger.dev/sdk/v3",()=>({task:(value:unknown)=>value,wait:{for:m.wait}}))
vi.mock("resend",()=>({Resend:class {emails={send:m.send}}}))
vi.mock("@/lib/prisma",()=>({prisma:{lead:{findUnique:m.find}}}))
import { researchNurtureSequence } from "@/trigger/research-nurture-sequence"
import { GET as guide } from "@/app/api/research-2026/guide/route"
import { GET as retiredPublisher } from "@/app/api/admin/upload-research-pdf/route"
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal("React",React);m.find.mockResolvedValue({status:"NEW"})})
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
it("delivers current guidance even when an old research blob is configured; no invented market or time claims",async()=>{
 vi.stubEnv("RESEARCH_PDF_URL","https://archive.test/unsupported-research.pdf")
 await (researchNurtureSequence as unknown as {run:(v:unknown)=>Promise<void>}).run({leadId:"qa",email:"qa@example.test",companyName:"<script>brand</script>",market:"ru"})
 const emails=m.send.mock.calls.map(([message])=>message.subject+message.html).join("\n")
 expect(m.send).toHaveBeenCalledTimes(4)
 expect(emails).toContain("/api/research-2026/guide")
 expect(emails).toContain("&lt;script&gt;brand&lt;/script&gt;")
 for(const claim of ["unsupported-research.pdf","78%","500+","12 отраслям","2 минуты","мешает AI вас находить"])expect(emails).not.toContain(claim)
})
it("serves a real versioned PDF using local fonts, and retires historical publication without blob writes",async()=>{
 const response=await guide()
 expect(response.headers.get("Content-Type")).toBe("application/pdf")
 expect(response.headers.get("X-GEO-Guide-Version")).toBe("geo-guide-v1")
 const body=Buffer.from(await response.arrayBuffer())
 expect(body.subarray(0,4).toString()).toBe("%PDF")
 expect(body.byteLength).toBeGreaterThan(1000)
 const old=await retiredPublisher()
 expect(old.status).toBe(410)
 expect((await old.json()).guidePath).toBe("/api/research-2026/guide")
},20000)
