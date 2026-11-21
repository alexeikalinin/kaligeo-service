import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
const mocks=vi.hoisted(()=>({session:vi.fn(),cookies:vi.fn(),load:vi.fn(),journal:vi.fn()}))
vi.mock("next/headers",()=>({cookies:mocks.cookies}))
vi.mock("@/lib/client-session",()=>({getClientSession:mocks.session}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUnique:mocks.load},implementationJournal:{findUnique:mocks.journal}}}))
import { GET, POST } from "@/app/api/report/[id]/implementation/route"
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("IMPLEMENTATION_JOURNAL_ENABLED","true");vi.stubEnv("CLIENT_SESSION_SECRET","test");vi.stubEnv("ADMIN_SESSION_TOKEN","");mocks.cookies.mockResolvedValue({get:()=>undefined});mocks.session.mockResolvedValue(null);mocks.load.mockResolvedValue({id:"j",clientId:"owner",reportToken:"shared"});mocks.journal.mockResolvedValue(null)})
afterEach(()=>vi.unstubAllEnvs())
const context={params:Promise.resolve({id:"j"})}
it("does not grant write/read access through a shared report token",async()=>{
 const req=new NextRequest("https://app.test/api/report/j/implementation?token=shared",{method:"POST",headers:{origin:"https://app.test"},body:"{}"})
 expect((await GET(req,context)).status).toBe(403)
 expect((await POST(req,context)).status).toBe(403)
 expect(mocks.journal).not.toHaveBeenCalled()
})
it("rejects cross-origin writes before accessing data",async()=>{
 const req=new NextRequest("https://app.test/api/report/j/implementation",{method:"POST",headers:{origin:"https://other.test"},body:"{}"})
 expect((await POST(req,context)).status).toBe(403)
 expect(mocks.load).not.toHaveBeenCalled()
})
it("returns an empty private journal for its authenticated owner",async()=>{
 mocks.session.mockResolvedValue("owner")
 const res=await GET(new NextRequest("https://app.test/api/report/j/implementation"),context)
 expect(res.status).toBe(200)
 expect(res.headers.get("cache-control")).toContain("no-store")
 expect((await res.json()).tasks).toEqual([])
})
it("requires a new revision instead of overwriting a concurrent change",async()=>{
 mocks.session.mockResolvedValue("owner");mocks.load.mockResolvedValue({id:"j",clientId:"owner",status:"COMPLETED"})
 mocks.journal.mockResolvedValue({data:{version:"implementation-journal-v1",revision:3,tasks:[],events:[]}})
 const req=new NextRequest("https://app.test/api/report/j/implementation",{method:"POST",headers:{origin:"https://app.test"},body:JSON.stringify({operation:"update",revision:1,taskId:"t",status:"implemented",note:"done"})})
 expect((await POST(req,context)).status).toBe(409)
})
