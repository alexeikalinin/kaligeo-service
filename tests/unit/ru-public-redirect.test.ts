import { afterEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { proxy } from "../../proxy"

function request(host: string, path: string, method = "GET") {
  return proxy(new NextRequest("https://" + host + path, { method, headers: { host } }))
}

afterEach(() => vi.unstubAllEnvs())

it.each([
  ["app.kaligeo.ru", "app.kaligeo.by", "/"],
  ...["/pricing", "/order", "/report/demo", "/legal/privacy", "/research-2026"]
    .map(path => ["app.kaligeo.ru", "app.kaligeo.by", path]),
  ["kaligeo.ru", "kaligeo.by", "/"],
  ["www.kaligeo.ru", "kaligeo.by", "/blog/geo-vs-seo.html"],
])("redirects %s to %s at %s without a loop", (from, to, path) => {
  const full = path + "?utm_source=google&x=a%2Fb&x=2"
  for (const method of ["GET", "HEAD"]) {
    const res = request(from, full, method)
    expect(res.status).toBe(307)
    expect(res.headers.get("location")).toBe("https://" + to + full)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(request(to, full, method).headers.has("location")).toBe(false)
  }
})

it.each(["/api/payment/create", "/my/login", "/report/123", "/report/recover", "/admin", "/preview/123", "/robots.txt"])("keeps %s on RU", path => {
  expect(request("app.kaligeo.ru", path).headers.get("x-region")).toBe("ru")
})

it("preserves writes and ignores lookalike domains", () => {
  expect(request("app.kaligeo.ru", "/pricing", "POST").headers.has("location")).toBe(false)
  expect(request("app.kaligeo.ru.example", "/pricing").headers.has("location")).toBe(false)
})

it("keeps the checker on BY even when RU reopens", () => {
  for (const enabled of ["false", "true"]) {
    vi.stubEnv("RU_PUBLIC_ENABLED", enabled)
    for (const method of ["GET", "HEAD"]) {
      const path = "/tools/domain-check?utm_source=google&x=a%2Fb&x=2"
      const response = request("app.kaligeo.ru", path, method)
      expect(response.status).toBe(301)
      expect(response.headers.get("location")).toBe("https://app.kaligeo.by" + path)
      expect(request("app.kaligeo.by", path, method).headers.has("location")).toBe(false)
    }
  }
  expect(request("app.kaligeo.ru", "/pricing").headers.get("x-region")).toBe("ru")
  expect(request("kaligeo.ru", "/").headers.has("location")).toBe(false)
})
