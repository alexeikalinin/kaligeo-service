import { it, expect, vi } from "vitest"
import { NextRequest } from "next/server"
import { POST } from "@/app/api/report/[id]/implementation/route"
const db = vi.hoisted(() => ({ data: null as any, text: "", client: "test" }))
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }))
vi.mock("@/lib/client-session", () => ({ getClientSession: async () => db.client }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    auditJob: {
      findUnique: async () => ({
        id: "test",
        clientId: "test",
        websiteUrl: "https://kaligeo.by",
        status: "COMPLETED",
      }),
    },
    implementationJournal: {
      findUnique: async () => ({ data: db.data }),
      create: async ({ data }: any) => {
        db.data = data.data
      },
    },
    $executeRaw: async (_: unknown, json: string) => {
      db.data = JSON.parse(json)
      return 1
    },
  },
}))
vi.mock("@/lib/analysis/public-page-fetch", () => ({
  fetchPublicPage: async (url: string) => ({
    url,
    status: 200,
    headers: { "content-type": "text/html" },
    body: url.endsWith("robots.txt")
      ? ""
      : "<main><p>Какие задачи решает аудит видимости и как мы проверяем ответы нейросетей на вопросы клиентов.</p>" +
        db.text +
        "</main>",
  }),
}))
it("checks actual publication separately from the owner's status and protects revisions", async () => {
  vi.stubEnv("CLIENT_SESSION_SECRET", "test")
  const origin = "https://app.kaligeo.by"
  const send = (body: object) =>
    POST(
      new NextRequest(origin + "/api/report/test/implementation", {
        method: "POST",
        headers: { origin },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "test" }) },
    )
  const plan = {
    operation: "plan",
    revision: 0,
    source: "manual",
    title: "Условия",
    action: "Раскрыть условия",
    owner: "Я",
    dueAt: null,
    url: "https://kaligeo.by/",
    phrase: "Пример расчёта",
  }
  expect((await send(plan)).status).toBe(200)
  const taskId = db.data.tasks[0].id
  expect(
    (await send({ operation: "update", revision: 1, taskId, status: "implemented", note: "Готово" })).status,
  ).toBe(200)
  expect(db.data.tasks[0].content.summary).toContain("без изменений")
  db.text = "<p>Пример расчёта</p>"
  const check = { operation: "recheck", revision: 2, taskId }
  expect((await send(check)).status).toBe(200)
  expect(db.data.tasks[0].content.summary).toContain("Новый признак")
  expect((await send(check)).status).toBe(409)
  db.client = "foreign"
  expect((await send({ ...check, revision: 3 })).status).toBe(403)
  vi.unstubAllEnvs()
})
