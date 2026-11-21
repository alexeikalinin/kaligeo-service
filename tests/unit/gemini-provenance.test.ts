import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import { summarizeModelIdentity } from "@/lib/analysis/model-identity"
import { compatibleMeasurements } from "@/lib/analysis/measurement-compatibility"
const m=vi.hoisted(()=>({fetch:vi.fn(),find:vi.fn(),create:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{serviceInquiry:{findFirst:m.find,create:m.create}}}))
// Uses the actually installed Google SDK; only the network is replaced.
import {geminiClient} from "@/lib/ai-clients/gemini"
import {probePlatforms} from "@/lib/ai-clients/preflight"
import type {MeasuredResponse} from "@/lib/ai-clients/types"
const raw=(modelVersion:unknown="gemini-returned-001")=>({modelVersion,responseId:"native-response",candidates:[{index:0,finishReason:"STOP",content:{role:"model",parts:[{text:"4"}]}}],usageMetadata:{promptTokenCount:2,candidatesTokenCount:1,totalTokenCount:3}})
beforeEach(()=>{vi.resetAllMocks();vi.stubEnv("GOOGLE_AI_API_KEY","unit-not-a-real-key");vi.stubGlobal("fetch",m.fetch);m.find.mockResolvedValue(null);m.create.mockResolvedValue({});m.fetch.mockImplementation(async()=>new Response(JSON.stringify(raw())))})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
it("preserves REST modelVersion/responseId through the installed SDK into both preflight and measurements",async()=>{
 const measured=await geminiClient.queryMeasured!("q")
 expect(measured.metadata).toMatchObject({resolvedModel:"gemini-returned-001",responseId:"native-response",completionStatus:"normal"})
 const probe=(await probePlatforms(["GEMINI"],{force:true}))[0]
 expect(probe.status).toBe("ok")
 expect(probe.measurement).toMatchObject({resolvedModel:"gemini-returned-001",visibilityEligible:true,modelIdentityAvailable:true})
 expect(m.fetch).toHaveBeenCalledTimes(2)
})
it("permits identical returned versions and rejects a changed or absent version under the same requested alias",async()=>{
 const passport=createMeasurementPassport(["GEMINI"],["q"])
 const job=(response:MeasuredResponse)=>({generatedQueries:["q"],selectedPlatforms:["GEMINI"],analysisSnapshot:{entityMeasurementVersion:"e",methodologyVersion:"m",measurementPassport:passport,modelIdentity:summarizeModelIdentity(["GEMINI"],["q"],passport.hash,[{platform:"GEMINI",query:"q",status:"COMPLETED",sourceEvidence:{responseMetadata:response.metadata}}])}})
 const a=job(await geminiClient.queryMeasured!("q")),b=job(await geminiClient.queryMeasured!("q"))
 expect(compatibleMeasurements(a,b)).toBe(true)
 m.fetch.mockImplementationOnce(async()=>new Response(JSON.stringify(raw("gemini-returned-002")))).mockImplementationOnce(async()=>new Response(JSON.stringify(raw(null))))
 expect(compatibleMeasurements(a,job(await geminiClient.queryMeasured!("q")))).toBe(false)
 expect(compatibleMeasurements(a,job(await geminiClient.queryMeasured!("q")))).toBe(false)
})
