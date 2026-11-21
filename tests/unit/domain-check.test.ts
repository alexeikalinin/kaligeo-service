import { expect, it } from "vitest"
import { robotsAllows, hasValidJsonLd } from "@/lib/analysis/domain-check"
it("evaluates path rules, groups and allow precedence", () => {
  expect(robotsAllows("User-agent: *\nDisallow: /private", "Googlebot")).toBe(true)
  expect(robotsAllows("User-agent: *\nDisallow: /", "Googlebot")).toBe(false)
  expect(robotsAllows("User-agent: GPTBot\nDisallow: /", "Googlebot")).toBe(true)
  expect(robotsAllows("User-agent: *\nDisallow: /\nUser-agent: Googlebot\nAllow: /", "Googlebot")).toBe(true)
  expect(robotsAllows("User-agent: *\nDisallow: /private*\nAllow: /private/public", "Googlebot", "/private/public")).toBe(true)
})
it("parses JSON-LD instead of accepting text strings or broken JSON", () => {
  expect(hasValidJsonLd('<p>"@type":"Organization"</p>')).toBe(false)
  expect(hasValidJsonLd('<script type="application/ld+json">{"@type":bad}</script>')).toBe(false)
  expect(hasValidJsonLd('<script type="application/ld+json">{ "@graph": [{ "@type" : "LocalBusiness" }] }</script>')).toBe(true)
})
