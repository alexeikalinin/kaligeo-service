import { enrich } from "@/lib/search/content"
import { NextRequest, NextResponse } from "next/server"
import { randomBytes } from "node:crypto"
import { prisma } from "@/lib/prisma"
import { getClientSession } from "@/lib/client-session"
import { marketFromHost } from "@/lib/market"
import { authorize, config, exchange, loadStats, lock, unlock } from "@/lib/search/connect"
import { standaloneSite, providerOf, csvRows, originOf, type Snapshot } from "@/lib/search/stats"
type Context = { params: Promise<{ provider: string; action: string }> }
export const maxDuration = 60
const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } })
async function handle(req: NextRequest, ctx: Context) {
  const { provider: name, action } = await ctx.params
  if (!["google", "yandex"].includes(name)) return fail(404, "Источник не найден")
  const provider = providerOf(name),
    cfg = config(provider),
    codeForm = provider === "yandex" && action === "code",
    callback = action === "callback" || codeForm
  const origin = req.nextUrl.origin
  if (
    !["https://app.kaligeo.by", "https://app.kaligeo.ru"].includes(origin) &&
    !(process.env.NODE_ENV !== "production" && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin))
  )
    return fail(403, "Неверный домен")
  if (
    callback && !codeForm
      ? req.method !== "GET"
      : req.method !== "POST" || req.headers.get("origin") !== origin
  )
    return fail(403, "Источник не подтверждён")
  const clientId = await getClientSession()
  if (!clientId) return fail(401, "Войдите в кабинет")
  const market = marketFromHost(req.headers.get("host")),
    cookie = "search_" + provider
  const redirect =
    provider === "yandex"
      ? "https://oauth.yandex.ru/verification_code"
      : origin + "/api/client/search/" + provider + "/callback"
  const stateContext = JSON.stringify([provider, clientId, market, origin])
  let job = "",
    verifier = "",
    code = ""
  function back(status: string) {
    const url = new URL("/my/search", origin)
    url.search = new URLSearchParams({ job, status }).toString()
    const res = NextResponse.redirect(url, 303)
    if (callback) res.cookies.delete(cookie)
    res.headers.set("Cache-Control", "private, no-store")
    res.headers.set("Referrer-Policy", "no-referrer")
    return res
  }
  try {
    let form: FormData | null = null
    if (callback) {
      if (!cfg) return back("setup")
      const info = unlock(req.cookies.get(cookie)?.value || "", stateContext, cfg.key)
      if (codeForm) {
        if (Number(req.headers.get("content-length")) > 4096) return back("expired")
        const input = await req.formData()
        job = info.job
        if (input.get("job") !== job) return back("expired")
        code = String(input.get("code") || "").trim()
        if (!/^[a-zA-Z0-9_-]{6,128}$/.test(code)) return back("expired")
      } else code = req.nextUrl.searchParams.get("code") || ""
      if ((!codeForm && info.state !== req.nextUrl.searchParams.get("state")) || info.until < Date.now())
        return back("expired")
      job = info.job
      verifier = info.verifier
      if (!code) return back("denied")
    } else {
      if (Number(req.headers.get("content-length")) > 2100000) return fail(413, "Файл слишком большой")
      form = await req.formData()
      job = String(form.get("job") || "")
    }
    const standalone = standaloneSite(job)
    if (standalone && action === "import") return fail(403, "Нужен аудит")
    const audit = standalone
      ? { websiteUrl: standalone }
      : await prisma.auditJob.findFirst({
          where: { id: job, market, clientId, status: "COMPLETED" },
          select: { websiteUrl: true },
        })
    if (!audit) return fail(403, "Нет доступа к сайту")
    const site = originOf(audit.websiteUrl),
      key = { clientId, market, site, provider },
      where = { clientId_market_site_provider: key },
      aad = JSON.stringify(key)
    if (action === "remove") {
      await prisma.searchConnection.deleteMany({ where: key })
      return back("removed")
    }
    const existing = await prisma.searchConnection.findUnique({ where })
    if (action === "import" && form) {
      const file = form.get("file"),
        end = String(form.get("end"))
      if (
        !file ||
        typeof file === "string" ||
        file.size > 2000000 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(end) ||
        !(Date.parse(end) <= Date.now()) ||
        new Date(end).toISOString().slice(0, 10) !== end
      )
        return back("csv")
      if (existing?.credential) return back("connected")
      const start = new Date(Date.parse(end) - 27 * 86400000).toISOString().slice(0, 10)
      const old = existing?.snapshot as Snapshot | undefined
      if (old && old.end > end) return back("csv")
      const previous =
        old && Date.parse(start) - Date.parse(old.end) === 86400000
          ? { start: old.start, end: old.end, rows: old.rows }
          : old?.end === end
            ? old.previous
            : undefined
      const snapshot = {
        start,
        end,
        rows: csvRows(await file.text()),
        manual: true,
        ...(previous ? { previous } : {}),
      }
      const data = { credential: "", property: site, syncedAt: new Date(), snapshot }
      if (existing)
        await prisma.searchConnection.updateMany({
          where: { ...key, credential: "", syncedAt: existing.syncedAt },
          data,
        })
      else await prisma.searchConnection.create({ data: { ...key, ...data } })
      return back("imported")
    }
    if (!cfg) return back("setup")
    if (action === "start") {
      const state = randomBytes(32).toString("base64url"),
        v = randomBytes(48).toString("base64url")
      const res = NextResponse.redirect(authorize(provider, redirect, state, v), 303)
      res.cookies.set(
        cookie,
        lock({ state, job, verifier: v, until: Date.now() + 600000 }, stateContext, cfg.key),
        { maxAge: 600, httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax", path: "/" },
      )
      return res
    }
    if (action !== "refresh" && !callback) return fail(404, "Нет операции")
    if (!callback && !existing?.credential) return back("expired")
    let grant = callback
      ? await exchange(provider, {
          code,
          redirect_uri: redirect,
          code_verifier: verifier,
        })
      : unlock(existing!.credential, aad, cfg.key)
    if (grant.expires < Date.now() + 90000) {
      if (!grant.refresh) return back("expired")
      grant = await exchange(provider, { refresh_token: grant.refresh })
      const encrypted = lock(grant, aad, cfg.key)
      if (
        !callback &&
        !(
          await prisma.searchConnection.updateMany({
            where: { ...key, credential: existing!.credential },
            data: { credential: encrypted },
          })
        ).count
      )
        return back("expired")
      if (existing) existing.credential = encrypted
    }
    const result = await loadStats(provider, site, grant, callback ? undefined : existing!.property)
    await enrich(result.snapshot, site, existing?.snapshot as Snapshot | undefined)
    const data = { ...result, credential: lock(grant, aad, cfg.key), syncedAt: new Date() }
    if (callback) await prisma.searchConnection.upsert({ where, create: { ...key, ...data }, update: data })
    else if (
      !(
        await prisma.searchConnection.updateMany({
          where: { ...key, credential: existing!.credential },
          data,
        })
      ).count
    )
      return back("expired")
    return back("ok")
  } catch (e) {
    if (e instanceof Error && /^provider [0-9]{3}$/.test(e.message)) {
      console.warn("Search sync", provider, action, e.message)
      if (e.message === "provider 403") return back("permission")
    }
    return back(
      action === "import" ? "csv" : e instanceof Error && e.message === "property" ? "property" : "failed",
    )
  }
}
export const GET = handle
export const POST = handle
