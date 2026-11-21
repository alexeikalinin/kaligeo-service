import { measuredSnapshot } from "@/tests/fixtures/measured-snapshot"
import { expect, it } from "vitest"
import { createMeasurementPassport, measurementNotes } from "@/lib/analysis/measurement-passport"
import { compatibleMeasurements } from "@/lib/analysis/measurement-compatibility"
import { mentionRate } from "@/lib/analysis/metric-definitions"
it("freezes request modes with stable hashes independent of platform order", () => {
  const a=createMeasurementPassport(["CHATGPT","PERPLEXITY","ALISA"],["q"])
  expect(a.hash).toBe(createMeasurementPassport(["ALISA","PERPLEXITY","CHATGPT"],["q"]).hash)
  expect(a.surfaces.find(s=>s.platform==="ALISA")?.model).toBe("yandexgpt-lite")
  expect(a.surfaces.find(s=>s.platform==="CHATGPT")?.search).toBe(false)
  expect(a.surfaces.find(s=>s.platform==="PERPLEXITY")?.nativeCitations).toBe(true)
  expect(a.hash).not.toBe(createMeasurementPassport(["CHATGPT"],["q2"]).hash)
})
it("does not backfill historical modes using current adapters", () => {
  expect(measurementNotes(null).join(" ")).toContain("не подтверждены")
  expect(measurementNotes(null).join(" ")).not.toContain("gpt-4o")
})
it("requires the same saved passport when either measurement has one", () => {
  const a={generatedQueries:["q"],selectedPlatforms:["CHATGPT"],analysisSnapshot:{entityMeasurementVersion:"e1",methodologyVersion:"m1",...measuredSnapshot()}}
  expect(compatibleMeasurements(a,a)).toBe(true)
  expect(compatibleMeasurements(a,{...a,analysisSnapshot:{entityMeasurementVersion:"e1",methodologyVersion:"m1"}})).toBe(false)
})
it("defines mention percentage and no-observation state explicitly", () => {
  expect(mentionRate(2,5)).toBe(40)
  expect(mentionRate(0,0)).toBeNull()
})
it("records explicitly requested limits and distinguishes an omitted temperature from a known value",()=>{
 const p=createMeasurementPassport(["GEMINI","ALISA","CHATGPT"],["q"])
 expect(p.surfaces.find(s=>s.platform==="GEMINI")).toMatchObject({maxOutputTokens:2048,temperature:null})
 expect(p.surfaces.find(s=>s.platform==="ALISA")).toMatchObject({maxOutputTokens:1000,temperature:0.4})
 expect(p.responsePolicyVersion).toBe("provider-completeness-v2")
})

it("records that Yandex Search does not apply the shared system instruction",async()=>{
 const {createHash}=await import("node:crypto")
 const p=createMeasurementPassport(["YANDEX_SEARCH_BE_RU"],["q"])
 expect(p.surfaces[0]).toMatchObject({model:null,systemPromptApplication:"unsupported",appliedSystemPromptHash:createHash("sha256").update("").digest("hex")})
 expect(measurementNotes({measurementPassport:p}).join(" ")).toContain("системная инструкция unsupported")
})
