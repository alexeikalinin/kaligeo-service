import { afterEach, expect, it, vi } from "vitest"
import { parseYandexSearchResponse } from "@/lib/ai-clients/yandex-search"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import { measurementSystemPrompt } from "@/lib/ai-clients/measurement-config"
import { SEARCH_AI_CLIENTS } from "@/lib/ai-clients/search-clients"
import { AI_CLIENTS } from "@/lib/ai-clients"
const payload = () => ({
  message: { role: "ROLE_ASSISTANT", content: "Brand appears here [2]. https://text.test" },
  sources: [{ url: "https://consulted.test", title: "Not cited", used: false }, { url: "https://cited.test", title: "Cited", used: true }],
  searchQueries: [{ text: "shops", reqId: "search-request" }],
  isAnswerRejected: false, problematicAnswer: false,
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers() })
it("separates explicitly used sources from merely consulted URLs and text links", () => {
  const r = parseYandexSearchResponse(payload(), "http-request", true)
  expect(r.citations).toEqual(["https://cited.test"])
  expect(r.searchExecution).toMatchObject({ status: "completed", providerResponseStatus: null,
    calls: [{ id: "search-request", status: null, action: "search", sources: ["https://consulted.test", "https://cited.test"] }],
    citations: [{ url: "https://cited.test", title: "Cited", startIndex: null, endIndex: null }], actualLocation: null, actualLocale: null })
  expect(r.metadata).toMatchObject({ completionStatus: "normal", requestId: "http-request", resolvedModel: null,
    responseId: null, finishReason: null, inputTokens: null, outputTokens: null, truncated: false })
})
it("does not mistake a text response or partial/unknown mode for confirmed generative search", () => {
  expect(parseYandexSearchResponse(payload()).metadata.completionStatus).toBe("unknown")
  expect(parseYandexSearchResponse(payload()).searchExecution?.status).toBe("unknown")
  expect(parseYandexSearchResponse({ ...payload(), searchQueries: undefined }, null, true).searchExecution?.status).toBe("missing")
  expect(parseYandexSearchResponse({ ...payload(), searchQueries: [{ reqId: "id" }] }, null, true).searchExecution?.status).toBe("missing")
  expect(parseYandexSearchResponse({ ...payload(), message: { content: "Brand", role: "ROLE_USER" } }, null, true).metadata.completionStatus).toBe("unknown")
  expect(parseYandexSearchResponse([payload()], null, true).metadata.completionStatus).toBe("unknown")
})
it("requires explicit source-used flags before a source list can establish citation metrics", () => {
  expect(parseYandexSearchResponse({ ...payload(), sources: [{ url: "https://site.test" }] }, null, true).citations).toBeUndefined()
  expect(parseYandexSearchResponse({ ...payload(), sources: undefined }, null, true).citations).toBeUndefined()
  expect(parseYandexSearchResponse({ ...payload(), sources: [] }, null, true).citations).toEqual([])
  expect(parseYandexSearchResponse({ ...payload(), sources: [{ url: "https://site.test", used: false }] }, null, true).citations).toEqual([])
  expect(parseYandexSearchResponse({ ...payload(), sources: [{ url: "javascript:bad", used: true }] }, null, true).citations).toBeUndefined()
})
it("uses documented rejection/problematic flags without translating warning text into invented statuses", () => {
  expect(parseYandexSearchResponse({ ...payload(), isAnswerRejected: true }, null, true).metadata).toMatchObject({ completionStatus: "refusal", refusal: true })
  expect(parseYandexSearchResponse({ ...payload(), problematicAnswer: true }, null, true).metadata).toMatchObject({ completionStatus: "filtered", filterReason: "problematicAnswer" })
  expect(parseYandexSearchResponse({ ...payload(), message: { role: "ROLE_ASSISTANT", content: "No results found." }, isAnswerRejected: undefined }, null, true).metadata.refusal).toBeNull()
})
it("records distinct RU/BE domain contexts, unsupported model controls and no system prompt", () => {
  const be = createMeasurementPassport(["YANDEX_SEARCH_BE_RU"], ["q"])
  const ru = createMeasurementPassport(["YANDEX_SEARCH_RU_RU"], ["q"])
  expect(be.hash).not.toBe(ru.hash)
  expect(be.hash).not.toBe(createMeasurementPassport(["YANDEXGPT"], ["q"]).hash)
  expect(be.surfaces[0]).toMatchObject({ provider: "Yandex Search API", model: null, maxOutputTokens: null, temperature: null,
    searchType: "SEARCH_TYPE_BE", requestedLocale: "ru-BY", userLocation: null, systemPromptMode: "unsupported", getPartialResults: false })
  expect(measurementSystemPrompt("YANDEX_SEARCH_BE_RU")).toBe("")
  expect(SEARCH_AI_CLIENTS.YANDEX_SEARCH_BE_RU).toBeDefined()
  expect(Object.keys(AI_CLIENTS)).toHaveLength(9)
})
it("requires a dedicated Search API key and folder rather than reusing relay credentials", async () => {
  vi.stubEnv("YANDEX_SEARCH_API_KEY", ""); vi.stubEnv("YANDEX_SEARCH_FOLDER_ID", "")
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch)
  const { createYandexSearchClient } = await import("@/lib/ai-clients/yandex-search")
  const client = createYandexSearchClient("YANDEX_SEARCH_BE_RU")
  expect(client.isConfigured()).toBe(false)
  await expect(client.queryMeasured!("q")).rejects.toThrow("key and folder")
  expect(fetch).not.toHaveBeenCalled()
})
it("sends one synchronous API request with BE/ru settings and never sends unsupported system/model fields", async () => {
  vi.resetModules()
  vi.stubEnv("YANDEX_SEARCH_API_KEY", "test"); vi.stubEnv("YANDEX_SEARCH_FOLDER_ID", "folder")
  const fetch = vi.fn(async () => new Response(JSON.stringify(payload()), { headers: { "x-request-id": "request" } })); vi.stubGlobal("fetch", fetch)
  const { createYandexSearchClient } = await import("@/lib/ai-clients/yandex-search")
  const controller = new AbortController()
  const result = await createYandexSearchClient("YANDEX_SEARCH_BE_RU").queryMeasured!("Where?", "DO NOT SEND THIS AS USER CONTEXT", { signal: controller.signal })
  const request = fetch.mock.calls[0] as unknown as [string, RequestInit]
  expect(request[0]).toBe("https://searchapi.api.cloud.yandex.net/v2/gen/search")
  const body = JSON.parse(request[1].body as string)
  expect(body).toEqual({ folderId: "folder", messages: [{ content: "Where?", role: "ROLE_USER" }],
    searchType: "SEARCH_TYPE_BE", searchFilters: [{ lang: "ru" }], getPartialResults: false,
    enableRichStructuredAnswer: true, fixMisspell: false, enableNrfmDocs: false })
  expect(JSON.stringify(body)).not.toContain("DO NOT SEND")
  expect(body).not.toHaveProperty("site"); expect(body).not.toHaveProperty("model")
  expect(request[1].signal).toBe(controller.signal)
  expect(result.metadata.requestId).toBe("request")
  expect(fetch).toHaveBeenCalledTimes(1)
})
it("does not retry a rejected paid request or expose provider error text", async () => {
  vi.resetModules()
  vi.stubEnv("YANDEX_SEARCH_API_KEY", "test"); vi.stubEnv("YANDEX_SEARCH_FOLDER_ID", "folder")
  const fetch = vi.fn(async () => new Response("private provider details", { status: 429 })); vi.stubGlobal("fetch", fetch)
  const { createYandexSearchClient } = await import("@/lib/ai-clients/yandex-search")
  await expect(createYandexSearchClient("YANDEX_SEARCH_RU_RU").queryMeasured!("q")).rejects.toThrow("Yandex Search HTTP 429")
  expect(fetch).toHaveBeenCalledTimes(1)
})
it("paces requests within the process and respects abort while waiting for a slot", async () => {
  vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-21T12:00:00Z"))
  vi.stubEnv("YANDEX_SEARCH_API_KEY", "test"); vi.stubEnv("YANDEX_SEARCH_FOLDER_ID", "folder")
  const fetch = vi.fn(async () => new Response(JSON.stringify(payload()))); vi.stubGlobal("fetch", fetch)
  const { createYandexSearchClient } = await import("@/lib/ai-clients/yandex-search")
  const client = createYandexSearchClient("YANDEX_SEARCH_BE_RU")
  await client.queryMeasured!("q1")
  const controller = new AbortController()
  const pending = client.queryMeasured!("q2", undefined, { signal: controller.signal })
  const rejected = expect(pending).rejects.toThrow("aborted")
  await vi.advanceTimersByTimeAsync(1000)
  expect(fetch).toHaveBeenCalledTimes(1)
  controller.abort(); await rejected
  expect(fetch).toHaveBeenCalledTimes(1)
})

it("keeps provider quality diagnostics and rejects malformed flags or ambiguous source-use evidence", () => {
  const diagnostic = parseYandexSearchResponse({ ...payload(), isBulletAnswer: true, fixedMisspellQuery: "fixed query", hints: ["hint"] }, null, true)
  expect(diagnostic.searchExecution?.providerDiagnostics).toMatchObject({ isBulletAnswer: true, isAnswerRejected: false, fixedMisspellQuery: "fixed query", hints: ["hint"] })
  expect(parseYandexSearchResponse({ ...payload(), isAnswerRejected: "true" }, null, true).metadata.completionStatus).toBe("unknown")
  const conflicting = { ...payload(), sources: [{ url: "https://site.test", used: true }, { url: "https://site.test", used: false }] }
  expect(parseYandexSearchResponse(conflicting, null, true).citations).toBeUndefined()
})
