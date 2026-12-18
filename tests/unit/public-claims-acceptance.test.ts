import {readFileSync,readdirSync} from "node:fs"
import {beforeEach,afterEach,expect,it,vi} from "vitest"
const m=vi.hoisted(()=>({send:vi.fn(),find:vi.fn(),wait:vi.fn()}))
vi.mock("@trigger.dev/sdk/v3",()=>({task:(value:unknown)=>value,wait:{for:m.wait}}))
vi.mock("resend",()=>({Resend:class {emails={send:m.send}}}))
vi.mock("@/lib/prisma",()=>({prisma:{freemiumScan:{findUnique:m.find}}}))
import {freemiumSequence} from "@/trigger/freemium-sequence"
beforeEach(()=>{vi.clearAllMocks();m.find.mockResolvedValue({id:"scan",companyName:"<script>Brand</script>",previewScore:0,niche:"Service",market:"ru",emailCaptured:"qa@example.test",platformScores:{},suggestedCompetitors:["Other"]})})
afterEach(()=>vi.restoreAllMocks())
it("does not deliver invented niche leaders, dynamic dominance or whole-AI conclusions in any of five emails",async()=>{
 await (freemiumSequence as unknown as {run:(value:unknown)=>Promise<void>}).run({scanId:"scan",email:"qa@example.test"})
 expect(m.send).toHaveBeenCalledTimes(5)
 const emails=m.send.mock.calls.map(([value])=>value.subject+value.html).join("\n")
 for(const unsupported of ["65+","уже в топе","AI игнорирует","AI вас почти не видит","Разрыв увеличивается каждый месяц","конкуренты растут","закрепляет текущих лидеров"])expect(emails).not.toContain(unsupported)
 expect(emails).toContain("Нишевой бенчмарк не измерен")
 expect(m.send.mock.calls.map(([value])=>value.html).join(" ")).not.toContain("<script>Brand</script>")
})
it.each(["ru","by"])("keeps %s visible and machine-readable claims scoped, without a fake scoring formula or market proof",market=>{
 const html=readFileSync(`landing/${market}/index.html`,"utf8")
 expect(html).not.toContain("частота упоминаний ×")
 expect(html).not.toContain("меньше недели")
 expect(html).not.toContain("получает трафик без клика")
 expect(html).toContain('data-geo-demo="illustration"')
 for(const match of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g))expect(()=>JSON.parse(match[1])).not.toThrow()
 for(const file of readdirSync(`landing/${market}/blog`).filter(file=>file.endsWith(".html"))){
  const article=readFileSync(`landing/${market}/blog/${file}`,"utf8")
  expect(article,file).toContain('data-geo-claims-policy="evidence-v1"')
  expect(article,file).toContain("не гарантируются")
 }
})
