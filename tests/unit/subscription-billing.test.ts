import { beforeEach, describe, expect, it, vi } from "vitest"
const m = vi.hoisted(() => ({ claim:vi.fn(), findSubs: vi.fn(), updateSub: vi.fn(), lastJob: vi.fn(), createJob: vi.fn(), trigger: vi.fn(), charge: vi.fn(), notify: vi.fn() }))
vi.mock("@trigger.dev/sdk/v3", () => ({ idempotencyKeys:{create:(key:string,options:{scope:string})=>options.scope==="global"?key:"wrong-scope"}, schedules: { task: (config: unknown) => config }, tasks: { trigger: m.trigger }, task: (config: unknown) => config }))
vi.mock("@/trigger/audit-pipeline", () => ({ auditPipeline: {} }))
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction:(fn: (tx:unknown)=>unknown)=>fn({auditJob:{create:m.createJob},subscription:{update:m.updateSub,updateMany:m.claim}}), subscription: { findMany: m.findSubs, updateMany:m.claim, update: m.updateSub }, auditJob: { updateMany:vi.fn(),findFirst: m.lastJob, create: m.createJob } } }))
vi.mock("@/lib/billing/alfabank", () => ({ chargeBinding: m.charge, merchantForMarket: () => ({ userName: "test", password: "test" }) }))
vi.mock("@/lib/billing/yookassa", () => ({ chargeSavedMethod: m.charge }))
vi.mock("@/lib/notify", () => ({ notifySubscriptionCharged: m.notify, notifySubscriptionPastDue: m.notify, notifySubscriptionCanceled: m.notify }))
import { subscriptionBilling } from "@/trigger/subscription-billing"
const run = () => (subscriptionBilling as unknown as { run: () => Promise<unknown> }).run()
const subscription = (tier = "MONITOR_PRO", failedChargeCount = 0) => ({ id: "sub-test", clientId: "client-test", market: "by", tier, provider: "alfabank", bindingId: "fake-binding", nextChargeAt: new Date("2026-10-01"), failedChargeCount, client: { email: "qa@example.com", companyName: "QA", websiteUrl: "https://example.com" } })
describe("Subscription lifecycle without bank calls", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    m.claim.mockResolvedValue({count:1})
    m.findSubs.mockResolvedValueOnce([subscription()]).mockResolvedValueOnce([])
    m.charge.mockResolvedValue({ ok: true })
    m.lastJob.mockResolvedValue({ id: "previous", subscriptionId:"sub-test", clientId:"client-test", clientEmail:"qa@example.com", market:"by", websiteUrl: "https://example.com", niche: "retail", competitors: [], recurringFrequency:"monthly" })
    m.createJob.mockResolvedValue({ id: "next-audit" })
    m.updateSub.mockResolvedValue({}); m.trigger.mockResolvedValue({}); m.notify.mockResolvedValue(undefined)
  })
  it.each([2,1])("delivers prepaid reports after cancellation with %i left even without a card",async remaining=>{
    m.findSubs.mockReset().mockResolvedValueOnce([{...subscription(),prepaidRemaining:remaining,renewalDisabled:true,bindingId:null}]).mockResolvedValueOnce([])
    await run()
    expect(m.charge).not.toHaveBeenCalled()
    expect(m.createJob.mock.calls[0][0].data.quotedMinor).toBe(0)
    expect(m.claim.mock.calls[0][0].data).toEqual({prepaidRemaining:{decrement:1}})
    expect(m.updateSub.mock.calls[0][0].data.nextChargeAt===null).toBe(remaining===1)
    expect(m.notify).not.toHaveBeenCalled()
  })
  it.each([["MONITOR_START", 9900], ["MONITOR_PRO", 39900], ["MONITOR_AGENT", 59900]])("uses BYN price and creates the next audit for %s", async (tier, amount) => {
    m.findSubs.mockReset().mockResolvedValueOnce([subscription(String(tier))]).mockResolvedValueOnce([])
    await run()
    expect(m.charge).toHaveBeenCalledWith(expect.objectContaining({ amount, currency: "933", bindingId: "fake-binding" }))
    expect(m.createJob).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tier, baselineJobId: "previous", clientId: "client-test", subscriptionId: "sub-test", market: "by" }) }))
    expect(m.trigger).toHaveBeenCalledWith("audit-pipeline", { jobId: "next-audit" },{idempotencyKey:"renewal-next-audit"})
  })
  it("preserves the valid schedule on renewal without inheriting prior attempts or follow-up timestamps",async()=>{
    m.lastJob.mockResolvedValue({id:"previous",subscriptionId:"sub-test",clientId:"client-test",clientEmail:"qa@example.com",market:"by",websiteUrl:"https://subscription-site.test",niche:"retail",competitors:[],recurringFrequency:"monthly",followUpSentAt:new Date(),followUpScheduledAt:new Date(),analysisSnapshot:{monitoringCadence:{state:"running",attemptId:"old-lease"}}})
    await run()
    const data=m.createJob.mock.calls[0][0].data
    expect(data).toMatchObject({recurringFrequency:"monthly",websiteUrl:"https://subscription-site.test",baselineJobId:"previous"})
    expect(data.followUpSentAt).toBeUndefined();expect(data.followUpScheduledAt).toBeUndefined();expect(data.analysisSnapshot).toBeUndefined()
  })
  it.each([null,"weekly","quarterly","unsupported"])("does not revive a disabled schedule or carry frequency %s into a tariff that disallows it",async recurringFrequency=>{
    m.findSubs.mockReset().mockResolvedValueOnce([subscription("MONITOR_START")]).mockResolvedValueOnce([])
    m.lastJob.mockResolvedValue({id:"previous",subscriptionId:"sub-test",clientId:"client-test",clientEmail:"qa@example.com",market:"by",websiteUrl:"https://example.com",niche:"retail",competitors:[],tier:"ADVANCED",recurringFrequency})
    await run();expect(m.createJob.mock.calls[0][0].data.recurringFrequency).toBeNull()
  })
  it.each([{clientEmail:"other@example.com"},{clientId:"other-client"},{market:"ru"},{subscriptionId:"other-subscription"},{websiteUrl:""}])("does not inherit a schedule from mismatched scope %j",async changed=>{
    m.lastJob.mockResolvedValue({id:"previous",subscriptionId:"sub-test",clientId:"client-test",clientEmail:"qa@example.com",market:"by",websiteUrl:"https://example.com",niche:"retail",competitors:[],recurringFrequency:"monthly",...changed})
    await run();expect(m.createJob.mock.calls[0][0].data.recurringFrequency).toBeNull()
  })
  it("does not enable a schedule when the subscription has no previous audit",async()=>{
    m.lastJob.mockResolvedValue(null);await run()
    expect(m.createJob.mock.calls[0][0].data).toMatchObject({websiteUrl:"https://example.com",recurringFrequency:null})
  })
  it("does not use a failed prior cycle as the renewal baseline",async()=>{
    const completed={id:"completed",subscriptionId:"sub-test",clientId:"client-test",clientEmail:"qa@example.com",market:"by",websiteUrl:"https://example.com",recurringFrequency:"monthly"}
    m.lastJob.mockImplementation(async ({where})=>where.status==="COMPLETED"?completed:{...completed,id:"failed",status:"FAILED"})
    await run()
    expect(m.createJob.mock.calls[0][0].data.baselineJobId).toBe("completed")
    expect(m.lastJob.mock.calls[0][0].where).toMatchObject({status:"COMPLETED",tier:"MONITOR_PRO",clientId:"client-test",clientEmail:"qa@example.com",market:"by"})
  })
  it("leaves an ambiguous bank result on hold until reconciled",async()=>{
    m.charge.mockRejectedValueOnce(Error("timeout"))
    await run()
    expect(m.claim).toHaveBeenCalledTimes(1)
    expect(m.claim.mock.calls[0][0].data).toMatchObject({nextChargeAt:null,lastChargeError:expect.stringMatching(/^RECONCILE:/)})
    expect(m.createJob).not.toHaveBeenCalled()
  })
  it("does not charge if another worker claimed the period",async()=>{
    m.claim.mockResolvedValueOnce({count:0})
    await run()
    expect(m.charge).not.toHaveBeenCalled()
  })
  it("does not launch an audit after a declined charge", async () => {
    m.charge.mockResolvedValue({ ok: false, error: "declined" })
    await run()
    expect(m.createJob).not.toHaveBeenCalled(); expect(m.trigger).not.toHaveBeenCalled()
    expect(m.claim).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ failedChargeCount: 1 }) }))
  })
  it("moves a subscription to past due after three declines", async () => {
    m.findSubs.mockReset().mockResolvedValueOnce([subscription("MONITOR_PRO", 2)]).mockResolvedValueOnce([])
    m.charge.mockResolvedValue({ ok: false, error: "declined" }); await run()
    expect(m.claim).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PAST_DUE", failedChargeCount: 3 }) }))
    expect(m.trigger).not.toHaveBeenCalled()
  })
  it("selects only active due subscriptions and does not charge canceled subscriptions", async () => {
    m.findSubs.mockReset().mockResolvedValue([]); await run()
    expect(m.findSubs).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: expect.objectContaining({ status: "ACTIVE", nextChargeAt: { lte: expect.any(Date) } }) }))
    expect(m.charge).not.toHaveBeenCalled()
  })
})
