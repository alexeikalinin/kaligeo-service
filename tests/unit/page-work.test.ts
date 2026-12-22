import { it, expect } from "vitest"
import { pageWork } from "@/lib/report/page-work"
const site = "https://example.org"
const docs = [{ url: site + "/repair", text: "Чистка XBOX + замена термопасты – 50 BYN" }]
const questions = [{ query: "Как заказать замену термопасты в Xbox?", hits: 0, total: 9 }]
it("ties the task to a matching product, actual site price and measured question", () => {
  const tasks = pageWork(site, docs, questions, 1)
  expect(tasks).toHaveLength(1)
  expect(tasks[0].lines.join(" ")).toContain(docs[0].text)
  expect(tasks[0].lines[0]).toContain("0/9")
  expect(pageWork(site, docs, [{ ...questions[0], hits: 8 }], 1)).toEqual([])
  expect(pageWork(site, docs, [{ ...questions[0], query: "Цена замены термопасты PS4?" }], 1)).toEqual([])
})
it("does not use a third party, a URL with credentials or a missing measurement", () => {
  for (const url of [
    "https://example.org.fake.com/repair",
    "https://guest@example.org/repair",
    "https://example.org/repair?secret=1",
  ])
    expect(pageWork(site, [{ ...docs[0], url }], questions, 1)).toEqual([])
  expect(pageWork(site, docs, [{ ...questions[0], total: 0 }], 1)).toEqual([])
})

it("binds a reviewed task to its exact question, URL and source quote", () => {
  const edit = {version:1,due:"2027-01-21",focus:{query:questions[0].query},
    draft:{url:docs[0].url,evidence:docs[0].text,heading:"Условия обслуживания",gap:"Покажите порядок записи.",copy:"Порядок записи."}} as import("@/lib/report/editorial").Editorial
  const first = (e:typeof edit) => pageWork(site,docs,questions,1,[e])[0]
  expect(first(edit).lines[3]).toContain("2027-01-21")
  expect(first({...edit,draft:{...edit.draft!,evidence:"Другая цитата"}}).lines[3]).not.toContain("2027-01-21")
  expect(first({...edit,focus:undefined}).lines[3]).not.toContain("2027-01-21")
})
