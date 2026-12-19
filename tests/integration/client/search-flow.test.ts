import { afterEach, beforeEach, it, expect, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET, POST } from "@/app/api/client/search/[provider]/[action]/route"
import { opportunities, csvRows } from "@/lib/search/stats"
import { planTask, readJournal, updateTask } from "@/lib/implementation/journal"
import { unlock } from "@/lib/search/connect"
vi.mock("@/lib/analysis/public-page-fetch", () => ({
  fetchPublicPage: async (url: string) => ({
    url,
    status: 200,
    headers: { "content-type": "text/html" },
    body: url.endsWith("robots.txt")
      ? ""
      : "<h1>GamePark</h1><p>Условия проведения праздника и подробные инструкции для наших посетителей.</p>",
  }),
}))
const storage = vi.hoisted(() => ({ client: "gamepark", row: null as any }))
vi.mock("@/lib/client-session", () => ({ getClientSession: async () => storage.client }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    auditJob: {
      findFirst: async ({ where }: any) =>
        where.clientId === "gamepark" && where.id === "job" ? { websiteUrl: "https://gamepark.by/" } : null,
    },
    searchConnection: {
      findUnique: async () => storage.row,
      upsert: async ({ create }: any) => (storage.row = create),
      updateMany: async ({ data }: any) => {
        Object.assign(storage.row, data)
        return { count: 1 }
      },
      deleteMany: async () => (storage.row = null),
    },
  },
}))
const origin = "https://app.kaligeo.by"
function route(provider: string, action: string, qs = "", cookie = "", job = "job") {
  const form = new FormData()
  form.set("job", job)
  if (action === "code") form.set("code", "vR23aZ098RsD8571")
  const cb = action === "callback"
  const req = new NextRequest(origin + "/api/client/search/" + provider + "/" + action + qs, {
    headers: { origin, host: "app.kaligeo.by", cookie },
    method: cb ? "GET" : "POST",
    body: cb ? undefined : form,
  })
  return (cb ? GET : POST)(req, { params: Promise.resolve({ provider, action }) })
}
beforeEach(() => {
  storage.client = "gamepark"
  storage.row = null
  for (const prefix of ["GSC", "YANDEX_WEBMASTER"]) {
    vi.stubEnv(prefix + "_CLIENT_ID", "demo")
    vi.stubEnv(prefix + "_CLIENT_SECRET", "testing")
  }
  vi.stubEnv("SEARCH_TOKEN_KEY", Buffer.alloc(32, 1).toString("base64"))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
it.each(["google", "yandex"])("GamePark authorizes, refreshes and disconnects %s", async (provider) => {
  const api = vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url)
    if (u.pathname.endsWith("/searchAnalytics/query")) {
      const dims = JSON.parse(String(init.body)).dimensions
      if (dims.length === 0) return Response.json({ rows: [{ impressions: 149, clicks: 1 }] })
      if (dims.length === 2)
        return Response.json({
          rows: [
            "https://evil.example/",
            "https://gamepark.by/?token=test",
            "https://gamepark.by/service",
          ].map((url, i) => ({ keys: ["Ремонт приставки", url], impressions: 99 - i })),
        })
    }

    if (u.pathname === "/token")
      return Response.json({
        access_token: "private-access",
        refresh_token: "private-refresh",
        expires_in: 3600,
      })
    if (u.pathname.endsWith("/sites"))
      return Response.json({
        siteEntry: [
          { siteUrl: "sc-domain:other.by", permissionLevel: "siteOwner" },
          { siteUrl: "sc-domain:gamepark.by", permissionLevel: "siteFullUser" },
        ],
      })
    if (u.pathname.endsWith("/user")) return Response.json({ user_id: 42 })
    if (u.pathname.endsWith("/hosts"))
      return Response.json({
        hosts: [{ host_id: "id", ascii_host_url: "https://gamepark.by/", verified: true }],
      })
    if (u.pathname.endsWith("/popular"))
      return Response.json({
        queries: [{ query_text: "Ремонт приставки", indicators: { TOTAL_SHOWS: 100, TOTAL_CLICKS: 4 } }],
      })
    if (u.pathname.includes("gamepark.by") && JSON.parse(String(init.body)).dimensions[0] === "query")
      return Response.json({ rows: [{ keys: ["Ремонт приставки"], clicks: 4, impressions: 100 }] })
    throw Error("unexpected request")
  })
  vi.stubGlobal("fetch", api)
  const res = await route(provider, "start"),
    link = new URL(res.headers.get("location")!)
  expect(link.searchParams.get("scope")).toBe(
    provider === "google"
      ? "https://www.googleapis.com/auth/webmasters.readonly"
      : "webmaster:hostinfo webmaster:verify",
  )
  expect(link.searchParams.has("code_challenge")).toBe(true)
  const cookie = res.headers.get("set-cookie")!.split(";")[0]
  const valid = "?code=fixture&state=" + link.searchParams.get("state")
  expect((await route(provider, "callback", "?state=bad", cookie)).headers.get("location")).toContain(
    "expired",
  )
  expect(api).not.toHaveBeenCalled()
  expect((await route(provider, "callback", valid, cookie)).headers.get("location")).toContain("status=ok")
  const siteJob = "site:https://gamepark.by"
  const first = await route(provider, "start", "", "", siteJob)
  const auth = new URL(first.headers.get("location")!)
  const session = first.headers.get("set-cookie")!.split(";")[0]
  if (provider === "yandex") {
    expect(auth.searchParams.get("redirect_uri")).toBe("https://oauth.yandex.ru/verification_code")
    expect(
      (await route(provider, "code", "", session, "site:https://other.by")).headers.get("location"),
    ).toContain("expired")
    expect((await route(provider, "code", "", session, siteJob)).headers.get("location")).toContain(
      "status=ok",
    )
  } else {
    expect(
      (
        await route(provider, "callback", "?code=ok&state=" + auth.searchParams.get("state"), session)
      ).headers.get("location"),
    ).toContain("status=ok")
  }
  expect((await route(provider, "import", "", "", siteJob)).status).toBe(403)
  expect(storage.row.snapshot.rows[0]).toMatchObject({ clicks: 4, impressions: 100 })
  if (provider === "google") {
    expect(storage.row.snapshot.totals).toEqual({ impressions: 149, clicks: 1 })
    expect(storage.row.snapshot.rows[0].review.proof).toContain("GamePark")
    expect(storage.row.snapshot.rows[0].page).toBe("https://gamepark.by/service")
  }
  expect(JSON.stringify(storage.row)).not.toContain("private-")
  expect(() => unlock(storage.row.credential, "someone else", Buffer.alloc(32, 1))).toThrow()
  expect((await route(provider, "refresh")).headers.get("location")).toContain("status=ok")
  storage.client = "stranger"
  expect((await route(provider, "remove")).status).toBe(403)
  storage.client = "gamepark"
  await route(provider, "remove")
  expect(storage.row).toBeNull()
})
it("uses comparable periods, keeps the baseline, rejects duplicates and records implementation", () => {
  const rows = csvRows('Запрос;Показы;Клики\n"Ремонт; HDMI";121;2\nКонсоли;70;0')
  const previous = {
    start: "2026-10-01",
    end: "2026-10-28",
    rows: csvRows("Top queries,Clicks,Impressions\nРемонт; HDMI,7,90"),
  }
  const snap = { rows, start: "2026-10-29", end: "2026-11-25", previous }
  const [loss, noBase] = opportunities(snap)
  expect(loss.delta).toBe(-5)
  expect(noBase.delta).toBeNull()
  expect(opportunities({ ...snap, start: "2026-10-30" })[0].delta).toBeNull()
  const input = {
    operation: "plan" as const,
    source: "google" as const,
    revision: 0,
    owner: "Менеджер",
    url: "https://gamepark.by/repair",
    dueAt: null,
    action: loss.action,
    title: loss.query,
  }
  const baseline = { start: snap.start, end: snap.end, clicks: 2, impressions: 121, manual: true }
  const j = planTask(readJournal(null), input, "client", input.url, baseline)
  expect(() => planTask(j, input, "client", input.url, baseline)).toThrow()
  expect(() => planTask(readJournal(null), input, "client", "https://other.by", baseline)).toThrow()
  const change = {
    operation: "update" as const,
    revision: 1,
    taskId: j.tasks[0].id,
    note: "Проверили страницу",
    status: "in_progress" as const,
  }
  const done = updateTask(
    updateTask(j, change, "client"),
    { ...change, revision: 2, status: "implemented", note: "Указаны условия ремонта" },
    "client",
  )
  expect(done.events).toHaveLength(3)
  expect(done.tasks[0].baseline).toEqual(baseline)
  expect(() => csvRows("query,clicks,impressions\nGamePark,,2")).toThrow()
})
