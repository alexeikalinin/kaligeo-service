import { expect, it } from "vitest"
import { measuredSnapshot } from "@/tests/fixtures/measured-snapshot"
import { compatibleMeasurements } from "@/lib/analysis/measurement-compatibility"
import { MODEL_IDENTITY_POLICY, readModelIdentity, summarizeModelIdentity } from "@/lib/analysis/model-identity"
import { createMeasurementPassport, measurementNotes } from "@/lib/analysis/measurement-passport"
const observation = (query: string, model: unknown = "actual-v1", platform = "CHATGPT") => ({ platform, query, status: "COMPLETED", trial: 0, runKey: "audit", sourceEvidence: { responseMetadata: { resolvedModel: model } } })
const job = () => ({ generatedQueries: ["q"], selectedPlatforms: ["CHATGPT"], analysisSnapshot: { entityMeasurementVersion: "e", methodologyVersion: "m", ...measuredSnapshot() } })

it("takes identity only from provider metadata, retaining requested model separately", () => {
  const p = createMeasurementPassport(["CHATGPT"], ["q"])
  const s = summarizeModelIdentity(["CHATGPT"], ["q"], p.hash, [observation("q", " actual-v1 ")])
  expect(s.platforms[0]).toMatchObject({ models: ["actual-v1"], state: "reported", reported: 1 })
  expect(p.surfaces[0].resolvedModel).toBeNull()
  expect(p.modelIdentityPolicy).toBe(MODEL_IDENTITY_POLICY)
  expect(readModelIdentity({ modelIdentity: s }, p.hash, ["CHATGPT"], ["q"])).toEqual(s)
})

it.each([null, undefined, "", "  ", 42])("does not use the requested alias as a fallback for missing identity (%s)", model => {
  const s = summarizeModelIdentity(["CHATGPT"], ["q"], "p", [{ ...observation("q"), sourceEvidence: { responseMetadata: { resolvedModel: model } } }])
  expect(s.platforms[0]).toMatchObject({ state: "unknown", unknown: 1, reported: 0, models: [] })
})

it("keeps absent, duplicate and mixed observations distinct", () => {
  const s = summarizeModelIdentity(["CHATGPT"], ["q1", "q2", "missing", "duplicate"], "p", [observation("q1", "a"), observation("q2", "b"), observation("duplicate"), observation("duplicate")])
  expect(s.platforms[0]).toMatchObject({ state: "mixed", models: ["a", "b"], expected: 4, reported: 2, missing: 1, duplicates: 1 })
})

it("isolates trials, monitoring runs, unrelated queries/platforms and failed attempts", () => {
  const s = summarizeModelIdentity(["CHATGPT"], ["q"], "p", [observation("q"), { ...observation("q", "other"), trial: 1 }, { ...observation("q", "other"), runKey: "monitor:day" }, { ...observation("q", "other"), status: "FAILED" }, observation("different", "other"), observation("q", "other", "CLAUDE")])
  expect(s.platforms[0]).toMatchObject({ models: ["actual-v1"], reported: 1, duplicates: 0 })
})

it("compares identical reported identifiers but rejects model changes under the same requested alias", () => {
  const a = job(), b = job()
  expect(compatibleMeasurements(a, b)).toBe(true)
  b.analysisSnapshot.modelIdentity.platforms[0].models = ["different-actual"]
  expect(a.analysisSnapshot.measurementPassport.hash).toBe(b.analysisSnapshot.measurementPassport.hash)
  expect(compatibleMeasurements(a, b)).toBe(false)
})

it("rejects both unknown identities, partially reported panels and mixed models", () => {
  const a = job()
  const unknown = { ...a, analysisSnapshot: { ...a.analysisSnapshot, modelIdentity: summarizeModelIdentity(["CHATGPT"], ["q"], a.analysisSnapshot.measurementPassport.hash, [observation("q", null)]) } }
  expect(compatibleMeasurements(unknown, unknown)).toBe(false)
  expect(compatibleMeasurements(a, unknown)).toBe(false)
  const missing = { ...a, analysisSnapshot: { ...a.analysisSnapshot, modelIdentity: summarizeModelIdentity(["CHATGPT"], ["q"], a.analysisSnapshot.measurementPassport.hash, []) } }
  expect(compatibleMeasurements(a, missing)).toBe(false)
  const mixed = job(); mixed.analysisSnapshot.modelIdentity.platforms[0].models.push("new")
  expect(compatibleMeasurements(a, mixed)).toBe(false)
})

it("rejects a stale or malformed JSON projection and reports limitations without promising immutable weights", () => {
  const a = job(), hash = a.analysisSnapshot.measurementPassport.hash
  expect(readModelIdentity(a.analysisSnapshot, "different", ["CHATGPT"], ["q"])).toBeNull()
  expect(readModelIdentity(a.analysisSnapshot, hash, ["CHATGPT"], ["different"])).toBeNull()
  a.analysisSnapshot.modelIdentity.platforms[0].reported = -1
  expect(readModelIdentity(a.analysisSnapshot, hash, ["CHATGPT"], ["q"])).toBeNull()
  expect(measurementNotes(job().analysisSnapshot).join(" ")).toContain("не доказывает неизменность весов")
})
