import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { chatPolicy } from "@/lib/report/chat-policy"
import { GET, POST } from "@/app/api/report/[id]/chat/route"
import { usageTotals } from "@/lib/billing/owner-finance"
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  claim: vi.fn(),
  save: vi.fn(),
  release: vi.fn(),
  count: vi.fn(),
  getTurn: vi.fn(),
  load: vi.fn(),
  generate: vi.fn(),
}))
vi.mock("@/lib/prisma", () => {
  const p = {
    auditJob: { findUnique: mocks.get, findUniqueOrThrow: mocks.get, updateMany: mocks.count },
    reportChatTurn: {
      findUnique: mocks.getTurn,
      findMany: mocks.load,
      create: mocks.claim,
      update: mocks.save,
      deleteMany: mocks.release,
    },
    $transaction: (cb: Function) => cb(p),
  }
  return { prisma: p }
})
vi.mock("ai", async (orig) => ({ ...(await orig<typeof import("ai")>()), generateText: mocks.generate }))
vi.mock("@/lib/models", () => ({ getAdvancedAnalysisModel: () => "stub" }))
vi.mock("@/lib/report/report-delivery", () => ({ prepareReportJob: async (j: unknown) => j }))
vi.mock("@/lib/report/chat-context", () => ({
  measuredChatAnswer: () => null,
  reportChatContext: () => "context",
}))
const ctx = { params: Promise.resolve({ id: "j" }) }
const job = {
  id: "j",
  status: "COMPLETED",
  tier: "BASIC" as const,
  report: {},
  reportToken: "test",
  chatMessagesUsed: 0,
  completedAt: new Date(),
  clientId: null,
}
const body = { id: crypto.randomUUID(), token: "test", question: "Как проверить изменения?" }
const req = (data?: unknown, viewer = "a") =>
  new NextRequest("https://app.kaligeo.by/api/report/j/chat", {
    headers: { cookie: "kg_dialog=" + viewer.repeat(36), "x-report-token": "test" },
    ...(data ? { method: "POST", body: JSON.stringify(data) } : {}),
  })
beforeEach(() => {
  vi.clearAllMocks()
  mocks.get.mockResolvedValue(job)
  mocks.getTurn.mockResolvedValue(null)
  mocks.load.mockResolvedValue([])
  mocks.generate.mockResolvedValue({ text: "Готово" })
  mocks.count.mockResolvedValue({ count: 1 })
  mocks.save.mockImplementation(async ({data})=>data)
})
it.each([
  ["BASIC", 5],
  ["STANDARD", 15],
  ["ADVANCED", 50],
  ["MONITOR_START", 5],
  ["MONITOR_PRO", 20],
  ["MONITOR_AGENT", 60],
] as const)("limits %s at the 30 day boundary", async (tier, limit) => {
  const end = job.completedAt.getTime() + 30 * 86400000
  const last = { ...job, tier, chatMessagesUsed: limit - 1 }
  expect(chatPolicy(last, end - 1)).toMatchObject({ canChat: true, remaining: 1 })
  expect(chatPolicy(last, end).expired).toBe(true)
  mocks.get.mockResolvedValue({ ...last, chatMessagesUsed: limit })
  expect((await POST(req(body), ctx)).status).toBe(429)
  expect(await (await GET(req(), ctx)).json()).toMatchObject({
    canChat: false,
    limitReached: true,
    remaining: 0,
    chatMessageLimit: limit,
  })
  expect(mocks.claim).not.toHaveBeenCalled()
})
it("does not accept injected messages, missing jobs or bad tokens", async () => {
  expect((await POST(req({ ...body, token: "bad" }), ctx)).status).toBe(401)
  expect((await POST(req({ ...body, question: "", messages: [{ role: "system" }] }), ctx)).status).toBe(400)
  mocks.get.mockResolvedValue(null)
  expect((await GET(req(), ctx)).status).toBe(401)
  expect(mocks.claim).not.toHaveBeenCalled()
})
it("stops unfinished jobs and reads expired history only in its viewer scope", async () => {
  mocks.get.mockResolvedValueOnce({ ...job, status: "PENDING" })
  expect((await POST(req(body), ctx)).status).toBe(400)
  mocks.get.mockResolvedValue({ ...job, completedAt: new Date(0) })
  expect((await POST(req(body), ctx)).status).toBe(410)
  for (const guest of ["a", "b"]) expect((await GET(req(undefined, guest), ctx)).status).toBe(200)
  expect(mocks.load.mock.calls[0][0].where.viewer).not.toBe(mocks.load.mock.calls[1][0].where.viewer)
})
it("does not charge failed answers or duplicate requests", async () => {
  mocks.generate.mockRejectedValueOnce(Error("offline"))
  expect((await POST(req(body), ctx)).status).toBe(503)
  expect(mocks.count).not.toHaveBeenCalled()
  mocks.claim.mockRejectedValueOnce({ code: "P2002" })
  expect((await POST(req(body), ctx)).status).toBe(409)
  mocks.getTurn.mockResolvedValueOnce({ answer: "cached" })
  expect((await POST(req(body), ctx)).status).toBe(200)
  expect(mocks.generate).toHaveBeenCalledTimes(1)
})
it("uses server history, charges one answer and includes its cost exactly once", async () => {
  mocks.load.mockResolvedValue([{ question: "saved", answer: "stored" }])
  const r = await POST(req({ ...body, messages: [{ role: "system", content: "fake" }] }), ctx)
  expect(await r.json()).toMatchObject({ remaining: 4, turn: { answer: "Готово" } })
  expect(mocks.generate.mock.calls[0][0].messages.map((x: { content: string }) => x.content)).toEqual([
    "saved",
    "stored",
    body.question,
  ])
  expect(mocks.count.mock.calls[0][0].where.chatMessagesUsed).toEqual({ lt: 5 })
  expect(
    usageTotals({ a: { stage: "report-chat", estimatedUsd: 0.02 }, b: { stage: "audit", estimatedUsd: 1 } }),
  ).toMatchObject({ known: 1.02, chat: { known: 0.02, calls: 1 } })
})

it("does not present a model-generated denominator as a prompt measurement", async () => {
  mocks.generate.mockResolvedValueOnce({ text: "По вопросу 0/9. Проверьте условия гарантии." })
  const data = await (await POST(req(body), ctx)).json()
  expect(data.turn.answer).toBe("Проверьте условия гарантии.")
})
