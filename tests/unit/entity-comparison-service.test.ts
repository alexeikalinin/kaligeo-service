import { beforeEach, expect, it, vi } from "vitest"
const mocks=vi.hoisted(()=>({load:vi.fn(),save:vi.fn(),cards:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{auditJob:{findUniqueOrThrow:mocks.load},$executeRaw:mocks.save}}))
vi.mock("@/lib/questions/business-map",()=>({mapHash:()=>"maphash"}))
vi.mock("@/lib/questions/question-cards",()=>({assertCardsApproved:mocks.cards}))
import { prepareEntityComparison } from "@/lib/analysis/entity-comparison-service"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import { questionHash } from "@/lib/questions/review"
const groups=[{entityId:"e",audienceId:"a",competitors:[{id:"c",name:"Other",aliases:[]}]}]
function job(){return{id:"j",selectedPlatforms:["CHATGPT"],generatedQueries:["q"],queryResults:[{id:"r",platform:"CHATGPT",query:"q",response:"Brand Other"}],analysisSnapshot:{businessMap:{},businessMapReview:{state:"approved",hash:"maphash"},questionReview:{state:"approved",hash:questionHash(["q"]),notes:""},measurementPassport:createMeasurementPassport(["CHATGPT"],["q"]),questionCards:[{query:"q",decision:"accept",entityId:"e",audienceId:"a",mentionRule:{metric:"company",names:["Brand"]}}]}}}
beforeEach(()=>{vi.clearAllMocks()})
it("labels post-response selection retrospective and saves evidence without new AI calls",async()=>{
 const j=job();mocks.load.mockResolvedValueOnce(j)
 mocks.save.mockImplementation(async(...args:unknown[])=>{
  const saved=JSON.parse(args.find(a=>typeof a==="string"&&a.startsWith('{"entityComparisonPanel"')) as string)
  mocks.load.mockResolvedValue({analysisSnapshot:saved});return 1
 })
 const result=await prepareEntityComparison("j",groups)
 expect(result.entitySoV.groups[0].platforms[0].members[0].share).toBe(50)
 expect(mocks.cards).toHaveBeenCalled()
 expect(JSON.stringify(mocks.save.mock.calls)).toContain("retrospective")
})
it("blocks stale question approval before saving a set",async()=>{
 const j=job();j.analysisSnapshot.questionReview.hash="stale";mocks.load.mockResolvedValue(j)
 await expect(prepareEntityComparison("j",groups)).rejects.toThrow("approved")
 expect(mocks.save).not.toHaveBeenCalled()
})
it("rejects a competing configuration written concurrently",async()=>{
 mocks.load.mockResolvedValueOnce(job()).mockResolvedValueOnce({analysisSnapshot:{entityComparisonPanel:{hash:"other"}}})
 mocks.save.mockResolvedValue(0)
 await expect(prepareEntityComparison("j",groups)).rejects.toThrow("Concurrent")
})
