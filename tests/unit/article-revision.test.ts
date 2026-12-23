import { expect, it, vi } from "vitest"
import { articles } from "../../lib/analysis/editorial-review"

const mocks = vi.hoisted(() => ({ write: vi.fn(), review: vi.fn() }))
vi.mock("../../lib/ai-clients/anthropic", () => ({ generateEditorialResponse: mocks.write }))
vi.mock("../../lib/ai-clients/gemini", () => ({ geminiClient: { isConfigured: () => true, queryMeasured: mocks.review } }))
vi.mock("../../lib/analysis/ai-meter", () => ({ meteredAiCall: (_p:string,_m:string,_n:number,work:()=>unknown) => work() }))
vi.mock("../../lib/analysis/stage-cache", () => ({ cachedInternalStep: (_p:string,_m:unknown,work:()=>unknown) => work() }))

it("uses independent feedback, verifies the revision and bounds retries on Start", async () => {
  const rows = [{version:1,review:"pass",draft:{url:"https://example.org/",quote:"Магазин",heading:"Выбор"}}] as Parameters<typeof articles>[0]
  const article = {title:"Как выбрать подходящий кабель",paragraphs:Array.from({length:4},(_,i)=>String(i)+"Проверьте тип разъёма на устройстве и маркировку. Совпадает ли разъём с указанным в документации?")}
  mocks.write.mockResolvedValue({response:JSON.stringify(article)})
  const revise = {metadata:{}, response:JSON.stringify({verdict:"revise",reason:"Уточните тип разъёма"})}
  mocks.review.mockResolvedValueOnce(revise).mockResolvedValueOnce({metadata:{},response:JSON.stringify({verdict:"pass",reason:"OK"})})
  expect(await articles(rows,"MONITOR_START")).toHaveLength(1)
  expect(JSON.parse(mocks.write.mock.calls[1][0]).reason).toBe("Уточните тип разъёма")
  mocks.write.mockClear()
  mocks.review.mockResolvedValue(revise)
  expect(await articles(rows,"MONITOR_START")).toHaveLength(0)
  expect(mocks.write).toHaveBeenCalledTimes(3)
})
