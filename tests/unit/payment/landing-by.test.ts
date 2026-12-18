import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { expect, it, vi } from "vitest"

it("BY: a bank denial keeps the same application on retry and shows a support reference", async () => {
  const html = readFileSync("landing/by/index.html", "utf8")
  const handler = html.split("/* ── CTA form submit ── */")[1].split("</script>")[0]
  const hint = { textContent: "", style: {} }
  const button = { disabled: false, innerHTML: "Оплатить" }
  const location = { href: "" }
  let submit!: (event: { preventDefault(): void }) => Promise<void>
  const form = {
    addEventListener: (_: string, fn: typeof submit) => { submit = fn },
    querySelector: (selector: string) => selector === ".form-hint" ? hint : selector === "#f-site" ? null : button,
  }
  const fields: Record<string, string> = {
    plan: "Базовый (149 BYN)", email: "qa@example.com", website: "https://kaligeo.by", name: "QA",
  }
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ jobId: "by-123" }))
    .mockResolvedValueOnce(Response.json({ errorCode: "5" }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ formUrl: "https://abby.rbsuat.com/payment/" }))
  runInNewContext(handler, {
    document: { getElementById: () => form, querySelectorAll: () => [] }, window: { location }, fetch,
    FormData: class { get(key: string) { return fields[key] } },
  })
  const event = { preventDefault: vi.fn() }
  await Promise.all([submit(event), submit(event)])
  expect(hint.textContent).toContain("by-123")
  expect(hint.textContent).toContain("Код банка: 5")
  expect(location.href).toBe("")
  await submit(event)
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/api/audit/submit", "/api/payment/create", "/api/payment/create",
  ])
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ jobId: "by-123", locale: "by" })
  expect(location.href).toBe("https://abby.rbsuat.com/payment/")
})
