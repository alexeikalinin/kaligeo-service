import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto"
import { type Provider, period, row, originOf, type Snapshot } from "./stats"
type Grant = { access: string; refresh: string; expires: number }
export function config(provider: Provider) {
  const prefix = provider === "google" ? "GSC" : "YANDEX_WEBMASTER"
  const id = process.env[prefix + "_CLIENT_ID"],
    secret = process.env[prefix + "_CLIENT_SECRET"]
  const key = Buffer.from(process.env.SEARCH_TOKEN_KEY || "", "base64")
  if (!id || !secret || key.length !== 32) return null
  return { id, secret, key }
}
export function lock(value: unknown, context: string, key: Buffer) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key, iv)
  c.setAAD(Buffer.from(context))
  const body = Buffer.concat([c.update(JSON.stringify(value)), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url")
}
export function unlock(value: string, context: string, key: Buffer) {
  const b = Buffer.from(value, "base64url"),
    d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12))
  d.setAAD(Buffer.from(context))
  d.setAuthTag(b.subarray(12, 28))
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString())
}
export function authorize(p: Provider, redirect: string, state: string, verifier: string) {
  const url = new URL(
    p === "google" ? "https://accounts.google.com/o/oauth2/v2/auth" : "https://oauth.yandex.ru/authorize",
  )
  url.search = new URLSearchParams({
    client_id: config(p)!.id,
    response_type: "code",
    redirect_uri: redirect,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    ...(p === "google"
      ? {
          scope: "https://www.googleapis.com/auth/webmasters.readonly",
          access_type: "offline",
          prompt: "consent",
        }
      : { scope: "webmaster:hostinfo webmaster:verify" }),
  }).toString()
  return url
}
async function request(url: string, init: RequestInit) {
  const r = await fetch(url, {
    ...init,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  })
  if (!r.ok) {
    const stage = url.endsWith("/token")
      ? "token"
      : url.endsWith("/user")
        ? "user"
        : url.endsWith("/hosts")
          ? "hosts"
          : "stats"
    const reason = await r
      .json()
      .then((x) => String(x.error_code ?? x.error?.status ?? ""))
      .catch(() => "")
    console.warn("Search response", stage, r.status, /^[A-Z_]{1,60}$/.test(reason) ? reason : "unknown")
    throw Error("provider " + r.status)
  }
  return r.json()
}
export async function exchange(
  p: Provider,
  params: { code: string; redirect_uri: string; code_verifier: string } | { refresh_token: string },
): Promise<Grant> {
  const { id, secret } = config(p)!
  const refresh = "refresh_token" in params
  const res = await request(
    p === "google" ? "https://oauth2.googleapis.com/token" : "https://oauth.yandex.ru/token",
    {
      method: "POST",
      body: new URLSearchParams({
        client_id: id,
        client_secret: secret,
        grant_type: refresh ? "refresh_token" : "authorization_code",
        ...params,
      }),
    },
  )
  if (!res.access_token || !(res.expires_in > 0)) throw Error("token")
  return {
    access: res.access_token,
    refresh: res.refresh_token || (refresh ? params.refresh_token : ""),
    expires: Date.now() + res.expires_in * 1000,
  }
}
export async function loadStats(p: Provider, site: string, grant: Grant, prior?: string) {
  const google = p === "google"
  const headers = {
    Authorization: (google ? "Bearer " : "OAuth ") + grant.access,
    "Content-Type": "application/json",
  }
  const base = google
    ? "https://www.googleapis.com/webmasters/v3/sites"
    : "https://api.webmaster.yandex.net/v4/user"
  let property: string,
    root = ""
  if (google) {
    const list = await request(base, { headers })
    const sites: string[] = (list.siteEntry ?? [])
      .filter((x: any) => ["siteOwner", "siteFullUser", "siteRestrictedUser"].includes(x.permissionLevel))
      .map((x: any) => x.siteUrl)
    property =
      [site + "/", "sc-domain:" + new URL(site).hostname].find(
        (x) => sites.includes(x) && (!prior || prior === x),
      ) || ""
  } else {
    const { user_id } = await request(base, { headers })
    if (!/^\d+$/.test(String(user_id))) throw Error("user")
    root = base + "/" + user_id + "/hosts"
    const list = await request(root, { headers })
    property = (list.hosts ?? []).find(
      (x: any) =>
        x.verified === true && originOf(x.ascii_host_url) === site && (!prior || prior === x.host_id),
    )?.host_id
  }
  if (!property) throw Error("property")
  async function query(offset: number) {
    const { start, end } = period(Date.now(), offset)
    if (google) {
      const run = (dimensions: string[], rowLimit: number) =>
        request(base + "/" + encodeURIComponent(property) + "/searchAnalytics/query", {
          method: "POST",
          headers,
          body: JSON.stringify({
            startDate: start,
            endDate: end,
            dimensions,
            ...(property.startsWith("sc-domain:")
              ? {
                  dimensionFilterGroups: [
                    {
                      filters: [
                        {
                          dimension: "page",
                          operator: "includingRegex",
                          expression: "^" + site.replace(/[.]/g, "\\.") + "/",
                        },
                      ],
                    },
                  ],
                }
              : {}),
            type: "web",
            rowLimit,
          }),
        })
      const [res, pages, overall] = await Promise.all([
        run(["query"], 100),
        run(["query", "page"], 1000).catch(() => null),
        run([], 1).catch(() => null),
      ])
      const top = new Map<string, { url: string; impressions: number }>()
      for (const x of pages?.rows ?? []) {
        const [q, path] = x.keys ?? []
        if (typeof path !== "string" || path.length > 2048 || !Number.isFinite(x.impressions)) continue
        try {
          const u = new URL(path)
          if (u.origin !== site || u.username || u.password || u.search || u.hash) continue
          if ((top.get(q)?.impressions ?? 0) < x.impressions)
            top.set(q, { url: u.href, impressions: x.impressions })
        } catch {
          continue
        }
      }
      const total = overall?.rows?.[0]
      return {
        start,
        end,
        ...(Number.isSafeInteger(total?.clicks) && Number.isSafeInteger(total?.impressions)
          ? { totals: { clicks: total.clicks, impressions: total.impressions } }
          : {}),
        rows: (res.rows ?? []).map((x: any) => ({
          ...row(x.keys[0], x.clicks, x.impressions),
          ...(Number.isFinite(x.position) && x.position > 0
            ? { position: Math.round(x.position * 10) / 10 }
            : {}),
          ...(top.has(x.keys[0]) ? { page: top.get(x.keys[0])!.url } : {}),
        })),
      }
    }
    const params = new URLSearchParams({
      order_by: "TOTAL_SHOWS",
      date_from: start,
      date_to: end,
      limit: "100",
    })
    for (const k of ["TOTAL_SHOWS", "TOTAL_CLICKS"]) params.append("query_indicator", k)
    const res = await request(
      root + "/" + encodeURIComponent(property) + "/search-queries/popular?" + params,
      { headers },
    )
    return {
      start: res.date_from?.slice(0, 10) ?? start,
      end: res.date_to?.slice(0, 10) ?? end,
      rows: (res.queries ?? [])
        .filter((x: any) => x.indicators?.TOTAL_SHOWS != null && x.indicators?.TOTAL_CLICKS != null)
        .map((x: any) => row(x.query_text, x.indicators.TOTAL_CLICKS, x.indicators.TOTAL_SHOWS)),
    }
  }
  const [current, previous] = await Promise.all([query(0), query(1)])
  const snapshot: Snapshot = { ...current, previous }
  return { property, snapshot }
}
