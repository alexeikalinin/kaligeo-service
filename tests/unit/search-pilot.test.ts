import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { mapHash, type BusinessMap } from "@/lib/questions/business-map"
import { questionHash } from "@/lib/questions/review"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import type { QuestionCard } from "@/lib/questions/question-cards"
const m=vi.hoisted(()=>({load:vi.fn(),save:vi.fn(),rows:vi.fn(),measure:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUniqueOrThrow:m.load},$executeRaw:m.save,measurementObservation:{findMany:m.rows}}}))
vi.mock("@/lib/analysis/measure-response",()=>({measureResponse:m.measure}))
import { runSearchPilot } from "@/lib/analysis/search-pilot"
const map:BusinessMap={entities:[{id:"shop",name:"FlowerShop",kind:"company",attributes:[],sources:[],confidence:"supported"}],relationships:[],audiences:[{id:"buyer",name:"Buyers",needs:["delivery"],entityIds:["shop"],sources:[],confidence:"supported"}],geography:[],scope:[{entityId:"shop",audienceId:"buyer",metric:"seller",rationale:"shop"}],unknowns:[]}
const card:QuestionCard={query:"Где заказать букет?",entityId:"shop",audienceId:"buyer",need:"delivery",intent:"choice",rationale:"supplier",expectedAnswer:"sellers",mentionRule:{metric:"seller",names:["FlowerShop"],explanation:"seller named"},evidence:[],decision:"accept",critique:"ok"}
function job(){return{id:"j",status:"COMPLETED",aiBudgetUsd:2,websiteUrl:"https://shop.test",selectedPlatforms:["CHATGPT"],generatedQueries:[card.query],analysisSnapshot:{businessMap:map,businessMapReview:{state:"approved",hash:mapHash(map)},questionCards:[card],questionReview:{state:"approved",hash:questionHash([card.query]),notes:""},measurementPassport:createMeasurementPassport(["CHATGPT"],[card.query])}}}
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv("SEARCH_PILOT_ENABLED","true");vi.stubEnv("MEASUREMENT_JOURNAL_ENABLED","true");vi.stubEnv("OPENAI_API_KEY","unit-test")
 m.load.mockResolvedValue(job());m.save.mockResolvedValue(1);m.rows.mockResolvedValue([]);m.measure.mockResolvedValue({response:"FlowerShop"})
})
afterEach(()=>vi.unstubAllEnvs())
it("freezes the approved pilot before paid calls and preserves its independent namespace",async()=>{
 const r=await runSearchPilot("j","OPENAI_SEARCH_BY_RU")
 expect(m.save.mock.invocationCallOrder[0]).toBeLessThan(m.measure.mock.invocationCallOrder[0])
 expect(m.measure).toHaveBeenCalledWith("j","OPENAI_SEARCH_BY_RU",card.query,0,r.plan.runKey)
 expect(r.plan.runKey).toMatch(/^search:/)
 expect(r.plan.questions[0]).toMatchObject({names:["FlowerShop"],metric:"seller"})
 expect(r.passport.surfaces[0]).toMatchObject({requestedLocale:"ru-BY",search:true})
 expect(r.summary.mentionRate).toBeNull()
 expect(m.rows.mock.calls[0][0].where).toMatchObject({runKey:r.plan.runKey,trial:0,platform:"OPENAI_SEARCH_BY_RU"})
 const sql=m.save.mock.calls.map(call=>call[0].join(" ")).join(" ")
 expect(sql).not.toContain('"report"');expect(sql).not.toContain('"QueryResult"')
})
it("replays the same plan/run/trial identity and keeps explicit new trials separate",async()=>{
 const first=await runSearchPilot("j","OPENAI_SEARCH_BY_RU",0)
 const replay=await runSearchPilot("j","OPENAI_SEARCH_BY_RU",0)
 const next=await runSearchPilot("j","OPENAI_SEARCH_BY_RU",1)
 expect(first.plan.hash).toBe(replay.plan.hash);expect(first.plan.runKey).toBe(next.plan.runKey)
 expect(m.measure.mock.calls.map(c=>c[3])).toEqual([0,0,1])
})
it("blocks a changed or concurrently frozen contract before paid requests",async()=>{
 m.save.mockResolvedValueOnce(0)
 await expect(runSearchPilot("j","OPENAI_SEARCH_BY_RU")).rejects.toThrow("contract changed")
 expect(m.measure).not.toHaveBeenCalled()
})
it("requires explicit flags, budget and configured provider before any paid request",async()=>{
 vi.stubEnv("SEARCH_PILOT_ENABLED","false")
 await expect(runSearchPilot("j","OPENAI_SEARCH_BY_RU")).rejects.toThrow("flags")
 vi.stubEnv("SEARCH_PILOT_ENABLED","true");m.load.mockResolvedValue({...job(),aiBudgetUsd:null})
 await expect(runSearchPilot("j","OPENAI_SEARCH_BY_RU")).rejects.toThrow("budget")
 expect(m.measure).not.toHaveBeenCalled()
})
it("rejects stale approval, unapproved target aliases and unsupported scope before requests",async()=>{
 const j=job();j.analysisSnapshot.questionReview.hash="stale";m.load.mockResolvedValue(j)
 await expect(runSearchPilot("j","OPENAI_SEARCH_BY_RU")).rejects.toThrow("approved")
 const other=job();other.analysisSnapshot.questionCards=[{...card,mentionRule:{...card.mentionRule,names:["invented"]}}];m.load.mockResolvedValue(other)
 await expect(runSearchPilot("j","OPENAI_SEARCH_BY_RU")).rejects.toThrow()
 expect(m.measure).not.toHaveBeenCalled()
 await expect(runSearchPilot("j","CHATGPT")).rejects.toThrow("preset")
 await expect(runSearchPilot("j","OPENAI_SEARCH_BY_RU",3)).rejects.toThrow("trial")
})
it("returns N/A and an unavailable outcome on a provider failure without leaking details",async()=>{
 m.measure.mockRejectedValue(new Error("private provider details"))
 const r=await runSearchPilot("j","OPENAI_SEARCH_BY_RU")
 expect(r.summary.mentionRate).toBeNull();expect(r.outcomes[0].status).toBe("unavailable")
 expect(JSON.stringify(r)).not.toContain("private provider details")
})
it("accepts the isolated Yandex search preset with dedicated credentials and no consumer-mode substitution",async()=>{
 vi.stubEnv("YANDEX_SEARCH_API_KEY","unit-test");vi.stubEnv("YANDEX_SEARCH_FOLDER_ID","folder")
 const result=await runSearchPilot("j","YANDEX_SEARCH_BE_RU")
 expect(result.plan.platform).toBe("YANDEX_SEARCH_BE_RU")
 expect(result.passport.surfaces[0]).toMatchObject({provider:"Yandex Search API",model:null,searchType:"SEARCH_TYPE_BE",userLocation:null,systemPromptMode:"unsupported"})
 expect(m.measure).toHaveBeenCalledWith("j","YANDEX_SEARCH_BE_RU",card.query,0,result.plan.runKey)
 expect(m.rows.mock.calls[0][0].where.platform).toBe("YANDEX_SEARCH_BE_RU")
})
