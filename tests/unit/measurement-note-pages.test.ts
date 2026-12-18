import {expect,it} from "vitest"
import JSZip from "jszip"
import {MEASUREMENT_NOTE_LAYOUT,paginateMeasurementNotes} from "@/lib/report/measurement-note-pages"
import {generatePptx} from "@/lib/report/pptx-gen"

it("keeps full source, CRLF and paragraph separators while bounding lines/pages",()=>{
 const notes=["Первая строка\r\nВторая строка", "Очень длинное пояснение ".repeat(25),"", "Последняя строка\n"]
 const result=paginateMeasurementNotes(notes,{columns:24,linesPerPage:3})
 expect(result.pages.length).toBeGreaterThan(3)
 expect(result.pages.map(page=>page.sourceText).join("")).toBe(notes.join("\n\n"))
 for(const page of result.pages)expect(page.lines.length).toBeLessThanOrEqual(3)
 expect(result.pages.flatMap(page=>page.lines).map(line=>line.text+line.breakAfter).join("")).toBe(result.sourceText)
})
it("wraps unbroken URLs without trimming characters or splitting Unicode graphemes",()=>{
 const url="https://пример.рф/"+"путь?x=1&more=".repeat(30)
 const source=["👨‍👩‍👧‍👦 👩🏽‍💻 e\u0301 Кириллица\t文 字",url]
 const result=paginateMeasurementNotes(source,{columns:16,linesPerPage:2})
 const boundaries=new Set([0,...Array.from(new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(result.sourceText),segment=>segment.index+segment.segment.length)])
 for(const line of result.pages.flatMap(page=>page.lines)){expect(boundaries.has(line.start)).toBe(true);expect(boundaries.has(line.end)).toBe(true)}
 expect(result.pages.map(page=>page.sourceText).join("")).toBe(source.join("\n\n"))
 expect(result.pages.flatMap(page=>page.lines).map(line=>line.text+line.breakAfter).join("")).toContain(url)
})
it("adds no empty slides and rejects invalid layout budgets",()=>{
 expect(paginateMeasurementNotes([]).pages).toEqual([])
 expect(paginateMeasurementNotes([""]).pages).toEqual([])
 for(const options of [{columns:0},{columns:4},{columns:201},{linesPerPage:0},{linesPerPage:41},{linesPerPage:1.5}])expect(()=>paginateMeasurementNotes(["Text"],options)).toThrow("budget")
})
const decode=(text:string)=>text.replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,"&")
it("writes readable bounded PPTX body shapes and retains the complete URL in speaker notes",async()=>{
 const url="https://example.test/"+"source-long-path/".repeat(300)+"?a=1&b=2"
 const notes=["Доказательство 👩🏽‍💻: источник и действие.",`Источник: ${url}. Повторная проверка: ${"Проверить смысл и дату. ".repeat(100)}`]
 const expected=paginateMeasurementNotes(notes)
 const buffer=await generatePptx({market:"ru",companyName:"QA",websiteUrl:"https://brand.test",completedAt:new Date("2026-12-04T00:00:00Z"),overallScore:50,visibilityScores:{CHATGPT:{platform:"CHATGPT",score:50,mentionCount:1,totalQueries:2}},weakPoints:[],actionPlan:{},measurementNotes:notes})
 const zip=await JSZip.loadAsync(buffer)
 const slides=[]
 for(const file of Object.values(zip.files).filter(file=>/^ppt\/slides\/slide\d+\.xml$/.test(file.name)).sort((a,b)=>Number(/slide(\d+)/.exec(a.name)![1])-Number(/slide(\d+)/.exec(b.name)![1]))){const xml=await file.async("string");if(xml.includes("Паспорт измерения"))slides.push(xml)}
 expect(slides).toHaveLength(expected.pages.length)
 expect(slides.length).toBeGreaterThan(3)
 for(const [index,xml]of slides.entries()){
  const shapes=[...xml.matchAll(/<p:sp>.*?<\/p:sp>/gs)].map(match=>match[0])
  const body=shapes.slice(1,-1)
  expect(body.length).toBeLessThanOrEqual(MEASUREMENT_NOTE_LAYOUT.linesPerPage)
  expect(body.flatMap(shape=>[...shape.matchAll(/<a:t>(.*?)<\/a:t>/gs)].map(match=>decode(match[1])))).toEqual(expected.pages[index].lines.filter(line=>line.text).map(line=>line.text))
  for(const shape of body){expect(shape).toContain('sz="1400"');expect(shape).toContain('typeface="Courier New"');expect(shape).not.toContain("normAutofit");expect(shape).not.toContain("spAutoFit")}
 }
 const noteXml=await Promise.all(Object.values(zip.files).filter(file=>/^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(file.name)).map(file=>file.async("string")))
 expect(noteXml.some(xml=>decode(xml).includes(url))).toBe(true)
})
