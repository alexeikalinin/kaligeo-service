import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterAll, beforeAll, expect, it, vi } from "vitest"
import { VerbatimInsights } from "@/components/report/VerbatimInsights"
import { PlatformIntelligence } from "@/components/report/PlatformIntelligence"
import { ExecutiveSummary } from "@/components/report/ExecutiveSummary"

// These components are also rendered on the server. Supply React for classic JSX transform in Vitest.
beforeAll(() => vi.stubGlobal("React", React))
afterAll(() => vi.unstubAllGlobals())

it("shows missing evidence instead of filling a real report with example answers", () => {
  const html = renderToStaticMarkup(React.createElement(VerbatimInsights, { quotes: [], companyName: "Retailer" }))
  expect(html).toContain("Сохранённые фрагменты ответов отсутствуют")
  expect(html).not.toContain("Где купить?")
  expect(html).not.toContain("бухгалтер")
})

it("renders actual saved evidence, escapes it, and identifies the API adapter", () => {
  const html = renderToStaticMarkup(React.createElement(VerbatimInsights, {
    companyName: "Retailer", quotes: [{ platform: "ALISA", query: "Где купить?", excerpt: "Retailer <script>bad()</script>", brandsMentioned: ["Retailer"], isOurs: true }],
  }))
  expect(html).toContain("YandexGPT Lite API (relay)")
  expect(html).toContain("Retailer")
  expect(html).toContain("&lt;script&gt;")
  expect(html).not.toContain("<script>")
  expect(html).not.toContain("демо")
})

it("does not infer model training sources or a schema effect from a platform score", () => {
  const html = renderToStaticMarkup(React.createElement(PlatformIntelligence, { insights: [{ platform: "ALISA", score: 10, insight: "", topSignal: "", yourStatus: "weak", actionHint: "" }] }))
  expect(html).toContain("YandexGPT Lite API (relay)")
  expect(html).toContain("Ответы пользовательского приложения могут отличаться")
  expect(html).toContain("Причина отсутствия и эффект правки требуют отдельных доказательств")
  expect(html).not.toContain("обучена")
  expect(html).not.toContain("2–4")
})

it("does not attribute a cross-platform alternative count to OpenAI", () => {
  const html = renderToStaticMarkup(React.createElement(ExecutiveSummary, {
    companyName: "Retailer", overallScore: 0, tier: "STANDARD", weakPoints: [],
    platformScores: { CHATGPT: { platform: "CHATGPT", score: 0, citationRate: 0, mentionCount: 0, totalQueries: 3 } },
    competitorMatrix: [{ name: "GeminiOnlyRival", platforms: ["GEMINI"], mentionCount: 2 }],
  }))
  expect(html).toContain("Низкий индекс в выборке")
  expect(html).not.toContain("В сохранённой выборке встречается альтернатива")
  expect(html).not.toContain("OpenAI API называет")
  expect(html).not.toContain("Невидимая компания")
})
