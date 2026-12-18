import { expect, it } from "vitest"
import { citedHeading } from "@/lib/report/cited-heading"
it("shows only observed headings and ignores embedded script text", () => {
  const url = "https://example.org/offer"
  expect(
    citedHeading(url, "<script><h1>hidden data</h1></script><h1>Ошибкa 404</h1>", "today"),
  ).toBeUndefined()
  expect(
    citedHeading(url, "<h1>Услуги центра</h1><h2>Что везти в <b>ремонт?</b></h2>", "today"),
  ).toMatchObject({
    url,
    checked: "today",
    heading: "Услуги центра",
    topics: ["Услуги центра", "Что везти в ремонт?"],
  })
})
