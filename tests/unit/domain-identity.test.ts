import { it, expect } from "vitest"
import { domainIdentity } from "@/lib/report/domain-identity"
const row = (response: string) => ({ query: "Кто это?", platform: "GEMINI", response })
it("counts each direct answer once and separates same-name domains from subdomains", () => {
  const info = domainIdentity("https://www.example.by", [
    row("example.ru и www.example.ru"),
    row("shop.example.by"),
    row("example.by.example.org"),
    row("нет адреса"),
  ])
  expect(info?.lines[0]).toContain("1 из 4")
  expect(info?.lines[1]).toContain("1 из 4")
  expect(info?.lines[1]).toContain("example.ru")
  expect(domainIdentity("https://example.by", [row("example.by")])).toBeUndefined()
  expect(domainIdentity("https://example.by", [])).toBeUndefined()
})
