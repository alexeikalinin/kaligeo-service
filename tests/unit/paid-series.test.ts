import { it, expect } from "vitest"
import { depth, summarize, repeatSections } from "../../lib/analysis/paid-series"
import type { QuestionCard } from "../../lib/questions/question-cards"
const cards = ["seller", "recognition"].map((metric, i) => ({
  decision: "accept",
  query: "q" + i,
  mentionRule: { metric, names: ["Shop"] },
})) as QuestionCard[]
const row = { query: "q0", platform: "CHATGPT", trial: 0, response: "Shop", model: "M1" }
it("matches subscriptions and excludes direct brand prompts, missing answers and mixed model versions", () => {
  for (const [a, b, n] of [
    ["BASIC", "MONITOR_START", 2],
    ["STANDARD", "MONITOR_PRO", 3],
    ["ADVANCED", "MONITOR_AGENT", 5],
  ] as const) {
    expect(depth(a)).toEqual(depth(b))
    expect(depth(a).trials).toBe(n)
  }
  const p = summarize(
    cards,
    ["CHATGPT", "GROK"],
    [row, row, { ...row, trial: 1, model: "M2" }, { ...row, query: "q1" }],
    2,
    "SEARCH",
    1,
  )
  expect(p.cells).toHaveLength(2)
  expect(p.cells.filter((x) => x.complete)).toHaveLength(0)
  expect(p.cells[1].count).toBe(0)
})
it("reports search and model trials separately, deduplicates citations and compares matched versions only", () => {
  const panel = summarize(
    cards,
    ["CHATGPT"],
    [
      row,
      { ...row, trial: 1, response: "Another" },
      {
        ...row,
        platform: "SEARCH",
        urls: ["https://a.by/", "https://a.by/?utm_source=openai#x", "file:///etc", "https://a.by/?key=1"],
      },
    ],
    2,
    "SEARCH",
    1,
  )
  expect(panel.cells[0].hits).toBe(1)
  expect(panel.online[0].hits).toBe(1)
  expect(panel.sources).toEqual([{ url: "https://a.by/", count: 1, query: "q0" }])
  expect(repeatSections(panel, panel).find((r) => r.id === "repeat-change")?.lines[0]).toContain(
    "версией модели — 1",
  )
})
import { qualityControl } from "../../lib/report/quality-control"
import { panelProgress } from "../../lib/report/panel-progress"
import { pairedOpportunities } from "../../lib/analysis/search-brief"
import { workbook } from "../../lib/report/workbook"
import JSZip from "jszip"
it("sends gaps to review and isolates changes by version", () => {
  const panel = summarize(cards, ["CHATGPT"], [row, { ...row, trial: 1, response: "x" }], 2, "SEARCH", 1)
  const wrap = (v: typeof panel) => ({ analysisStages: { repeats: { value: v } } })
  expect(qualityControl(wrap(panel))?.needsReview).toBe(true)
  expect(panelProgress(wrap(panel), wrap(panel))).toMatchObject({ mixed: 1, up: 0, down: 0, matched: 1 })
  expect(
    panelProgress(wrap(panel), wrap({ ...panel, cells: [{ ...panel.cells[0], models: ["new"] }] }))?.matched,
  ).toBe(0)
  expect(qualityControl(wrap({ ...panel, cells: [{ ...panel.cells[0], hits: 8 }] }))?.critical).toHaveLength(
    1,
  )
  const stats = {
    start: "2026-10-01",
    end: "2026-10-28",
    rows: [
      { query: "Q0?", impressions: 56, clicks: 4 },
      { query: "unrelated", clicks: 0, impressions: 155 },
    ],
  }
  expect(pairedOpportunities(stats, panel)).toHaveLength(1)
})
it("exports scalar text only, even when a question starts with a spreadsheet formula", async () => {
  const panel = summarize(cards, ["CHATGPT"], [row], 2, "SEARCH", 1)
  panel.cells[0].query = "=1+1 & <example>"
  const file = await JSZip.loadAsync(await workbook({ analysisStages: { repeats: { value: panel } } }))
  const xml = await file.file("xl/worksheets/sheet3.xml")!.async("string")
  expect(xml).toContain("=1+1 &amp; &lt;example&gt;")
  expect(xml).not.toContain("<f>")
})
import {unsupportedPromise} from '../../lib/report/claim-check'
it('rejects invented trade-in, pricing and warranty terms but allows a question for the seller',()=>{
 const source='Магазин приставок и цифровых развлечений'
 expect(unsupportedPromise('Магазин предлагает обмен дисков с гарантией.',source)).toBe(true)
 expect(unsupportedPromise('В этом магазине вы сможете обменять свои диски.',source)).toBe(true)
 expect(unsupportedPromise('Цена 150 BYN.',source)).toBe(true)
 expect(unsupportedPromise('Уточните, возможен ли обмен дисков. Какие документы потребуются?',source)).toBe(false)
})
it("checks addresses in examples, titles and questions against a full source address",()=>{
 const source="Магазин на улице Первомайской, 12"
 expect(unsupportedPromise("Например, на улице Первомайской, 12.",source)).toBe(false)
 expect(unsupportedPromise("Вы на улице Первомайской, 1?",source)).toBe(true)
 expect(unsupportedPromise("Магазин на ул. Ленина, 10.",source)).toBe(true)
 expect(unsupportedPromise("Например, на улице Первомайской.","Информация о магазине")).toBe(true)
 expect(unsupportedPromise("У магазина позитивные отзывы.",source)).toBe(true)
 expect(unsupportedPromise("Сверьте адрес с карточкой филиала.",source)).toBe(false)
})
it("blocks an unsupported address in a generated article even if the draft passed",()=>{
 const panel=summarize(cards,["CHATGPT"],[row],2,"SEARCH",1)
 const draft={url:"https://shop.by",quote:"Каталог",heading:"Тема",copy:"Список",faq:"Проверка",metric:"Повтор"}
 const articles=[{url:draft.url,title:"Как нас найти",paragraphs:["Мы на улице Ленина, 8."]}]
 const snapshot={analysisStages:{repeats:{value:panel},editorial:{value:{version:1,draft,articles}}}}
 expect(qualityControl(snapshot)?.critical.join()).toContain("источник статьи")
})

it("rejects invented service locations even in illustrative examples", async () => {
  const {unsupportedPromise}=await import("../../lib/report/claim-check")
  expect(unsupportedPromise("Обменять диски можно в специализированных магазинах, таких как Game Park.", "Про Game Park")).toBe(true)
  expect(unsupportedPromise("Можно ли обменять диски?", "Про Game Park")).toBe(false)
})
