import { it, vi, expect } from "vitest"
import { NextRequest } from "next/server"
import { POST } from "@/app/api/client/editor/route"
import { validateDraft } from "@/lib/search/editor"
const db = vi.hoisted(() => ({ journal: null as any, body: "", verified: true, quota: 1 }))
vi.mock("@/lib/client-session", () => ({ getClientSession: async () => "owner" }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $executeRaw: async () => db.quota,
    searchConnection: {
      findMany: async () =>
        db.verified
          ? [
              {
                provider: "google",
                snapshot: {
                  start: "2026-11-19",
                  end: "2026-12-16",
                  rows: [{ query: "как попасть в ответы нейросетей", clicks: 0, impressions: 13 }],
                },
              },
            ]
          : [],
      findUnique: async () => db.journal,
      createMany: async ({ data }: any) => {
        db.journal = data[0]
        return { count: 1 }
      },
      updateMany: async ({ data }: any) => {
        db.journal = data
        return { count: 1 }
      },
      upsert: async () => ({}),
    },
  },
}))
const draft = vi.hoisted(() => ({
  intent: "Выбор площадки",
  strength: "Список площадок",
  gap: "Как оценить площадку",
  anchor: 0,
  peers: [{ anchor: 0, difference: "Есть критерии выбора" }],
  placement: "После списка",
  heading: "С чего начать",
  copy: "Спросите нейросеть о выборе услуги и посмотрите, на какие отраслевые материалы она ссылается.",
  faq: "С чего начать? С вопросов клиентов.",
}))
vi.mock("@/lib/ai-clients/anthropic", () => ({
  generateEditorialResponse: async () => ({
    metadata: { completionStatus: "normal" },
    response: JSON.stringify({ ...draft, evidence: 0, differences: ["Проверенное сравнение"] }),
  }),
}))
vi.mock("@/lib/analysis/public-page-fetch", () => ({
  fetchPublicPage: async (url: string) => ({
    url,
    status: 200,
    headers: { "content-type": "text/html" },
    body: url.endsWith("robots.txt")
      ? ""
      : "<title>Источники</title><p>Как попасть в ответы нейросетей и как проверить на практике результат внедрения.</p>" +
        db.body,
  }),
}))
const url = "https://kaligeo.by/blog/kak-popast-v-ai.html",
  origin = "https://app.kaligeo.by"
const send = (input: unknown) =>
  POST(
    new NextRequest(origin + "/api/client/editor", {
      method: "POST",
      headers: { origin, host: "app.kaligeo.by" },
      body: JSON.stringify({ input, job: "site:https://kaligeo.by" }),
    }),
  )
it("handles connected site without audit, compares sources and checks publication", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test")
  const request = { operation: "analyse", url, peers: ["https://example.org/article"] }
  expect((await send({ ...request, url: "https://other.example/" })).status).toBe(400)
  const res = await send(request)
  expect((await res.json()).draft.peers[0].quote).toBe("Источники")
  const plan = {
    operation: "plan",
    revision: 0,
    source: "google",
    title: "как попасть в ответы нейросетей",
    action: draft.copy,
    owner: "Я",
    dueAt: null,
    url,
    phrase: draft.copy,
  }
  expect((await send(plan)).status).toBe(200)
  const task = db.journal.snapshot.tasks[0]
  expect(task.baseline.impressions).toBe(13)
  const taskId = task.id
  expect(
    (await send({ operation: "update", revision: 1, taskId, status: "in_progress", note: "На согласовании" }))
      .status,
  ).toBe(200)
  expect(
    (await send({ operation: "update", revision: 2, taskId, status: "implemented", note: "Проверка" }))
      .status,
  ).toBe(200)
  expect(db.journal.snapshot.tasks[0].content.summary).toContain("без изменений")
  db.body = "<p>" + draft.copy + "</p>"
  const check = { operation: "recheck", revision: 3, taskId }
  expect((await send(check)).status).toBe(200)
  expect(db.journal.snapshot.tasks[0].content.summary).toContain("Новый признак")
  expect((await send(check)).status).toBe(409)
  db.quota = 0
  expect((await send(request)).status).toBe(429)
  db.verified = false
  expect((await send(request)).status).toBe(403)
  vi.unstubAllEnvs()
})
it("rejects invented anchors, numbers and copied text", () => {
  const own = { url, hash: "test", lines: ["Тема страницы"] },
    peer = { ...own, lines: ["Площадки для размещения"] }
  const check = (patch: object) => validateDraft(JSON.stringify({ ...draft, ...patch }), [own, peer])
  expect(() => check({ anchor: 5 })).toThrow()
  expect(() => check({ copy: draft.copy + " Стоимость 500 BYN." })).toThrow()
  own.lines = ["Срок 20 дней. В выборке 60 вопросов."]
  expect(() => check({ copy: draft.copy + " Компанию упоминают в 20% случаев, конкурента в 60%." })).toThrow()
  expect(() => check({ faq: "What does our evaluation really measure today?" })).toThrow()
  peer.lines = [draft.copy]
  expect(() => check({})).toThrow()
})

it("keeps editorial anchors inside visible blocks", async () => {
  const {excerptLines} = await import("@/lib/search/editor")
  const blocks = ["Первый абзац с условиями покупки. ".repeat(6).trim(), "Отдельный заголовок"]
  expect(excerptLines("Каталог",blocks,blocks.join(" "))).toEqual(["Каталог", ...blocks])
})
