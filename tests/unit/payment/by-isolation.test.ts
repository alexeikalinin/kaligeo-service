import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { confirmedByTestPayment } from "@/lib/billing/by-test"
import { POST } from "@/app/api/payment/create/route"

const { findUnique, update } = vi.hoisted(() => ({ findUnique: vi.fn(), update: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ prisma: { auditJob: { findUnique, update } } }))
const job = { id: "approved", tier: "BASIC", market: "by", companyName: "QA", paidAt: null, alfaBankOrderId: null }
const bank = vi.fn()
const submit = () => POST(new NextRequest("https://app.kaligeo.by/api/payment/create", {
  method: "POST", body: JSON.stringify({ jobId: "approved", test: true, sandbox: true }),
}))
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("BY_TEST_JOB_ID", job.id)
  vi.stubEnv("BY_TEST_ALFA_USER", "qa-api")
  vi.stubEnv("BY_TEST_ALFA_PASS", "fake")
  vi.stubEnv("BY_TEST_UNTIL", new Date(Date.now() + 60000).toISOString())
  vi.stubEnv("ALFABANK_SANDBOX", "false")
  vi.stubEnv("ALFABANK_USER", "normal-api")
  vi.stubGlobal("fetch", bank)
  findUnique.mockResolvedValue(job)
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
it("uses isolated BY credentials for a server-selected BASIC job only", async () => {
  bank.mockResolvedValueOnce(Response.json({orderId:"bank",formUrl:"https://abby.rbsuat.com/payment/"}))
  expect((await submit()).status).toBe(200)
  expect(bank.mock.calls[0][0]).toBe("https://abby.rbsuat.com/payment/rest/register.do")
  expect(new URLSearchParams(bank.mock.calls[0][1].body).get("userName")).toBe("qa-api")
  expect(update).toHaveBeenCalledTimes(1)
})
it("ignores client test flags for an ordinary job", async () => {
  findUnique.mockResolvedValue({...job,id:"another"})
  bank.mockResolvedValueOnce(Response.json({errorCode:5}))
  await POST(new NextRequest("https://app.kaligeo.by/api/payment/create", {
    method:"POST",body:JSON.stringify({jobId:"another",test:true,sandbox:true,source:"qa"}),
  }))
  expect(bank.mock.calls[0][0]).toBe("https://ecom.alfabank.by/payment/rest/register.do")
  expect(new URLSearchParams(bank.mock.calls[0][1].body).get("userName")).toBe("normal-api")
})
it("blocks a shared sandbox for other BY orders", async () => {
  findUnique.mockResolvedValue({...job,id:"another"})
  vi.stubEnv("ALFABANK_SANDBOX","true")
  expect((await submit()).status).toBe(503)
  expect(bank).not.toHaveBeenCalled()
})
it.each([{tier:"MONITOR_START"},{market:"ru"}])("rejects a mismatched job %j",async override=>{
  findUnique.mockResolvedValue({...job,...override})
  expect((await submit()).status).toBe(403)
  expect(bank).not.toHaveBeenCalled()
})
it("rejects an expired grant without live fallback",async()=>{
  vi.stubEnv("BY_TEST_UNTIL","2020-01-01")
  expect((await submit()).status).toBe(403)
  expect(bank).not.toHaveBeenCalled()
})
it("does not accept an unexpected bank redirect",async()=>{
  bank.mockResolvedValueOnce(Response.json({orderId:"bank",formUrl:"https://ecom.alfabank.by/payment/"}))
  expect((await submit()).status).toBe(502)
  expect(update).not.toHaveBeenCalled()
})
it("checks the paid amount, currency, code, number and final state before dispatch",async()=>{
  for (const change of [{orderNumber:"other"},{currency:"643"},{amount:100},{orderStatus:1},{errorCode:"5"},{}]) {
    bank.mockResolvedValueOnce(Response.json({orderNumber:"approved",currency:"933",amount:14900,orderStatus:2,errorCode:"0",...change}))
    expect(await confirmedByTestPayment({...job,alfaBankOrderId:"bank"})).toBe(Object.keys(change).length===0)
  }
})
