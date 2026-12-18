/** Operator-only pilot presets. Not added to the nine production Platform enum values. */
const base = {
  provider: "OpenAI", model: "gpt-6.1-terra", mode: "api-search", search: true,
  maxOutputTokens: 2048, temperature: null, nativeCitations: true,
  endpoint: "responses", tool: "web_search", toolChoice: "required", maxToolCalls: 1,
  externalWebAccess: true, searchContextSize: "medium", reasoningEffort: "low",
  session: "stateless", store: false, consumerEquivalence: "unverified",
  responseDialectVersion: "openai-responses-search-v1", reserveUsd: 0.10,
  serviceTier: "default", promptCacheOptions: { mode: "implicit", ttl: "30m" },
} as const
export const OPENAI_SEARCH_MEASUREMENT_CONFIG = {
  OPENAI_SEARCH_BY_RU: { ...base, requestedLocale: "ru-BY", userLocation: { type: "approximate", country: "BY", city: "Minsk", timezone: "Europe/Minsk" }, systemPromptSuffix: "Answer in Russian." },
  OPENAI_SEARCH_RU_RU: { ...base, requestedLocale: "ru-RU", userLocation: { type: "approximate", country: "RU", city: "Moscow", timezone: "Europe/Moscow" }, systemPromptSuffix: "Answer in Russian." },
  OPENAI_SEARCH_US_EN: { ...base, requestedLocale: "en-US", userLocation: { type: "approximate", country: "US", city: "New York", timezone: "America/New_York" }, systemPromptSuffix: "Answer in English." },
} as const
export type OpenAISearchPlatform = keyof typeof OPENAI_SEARCH_MEASUREMENT_CONFIG
const yandexBase = {
  provider: "Yandex Search API", model: null, mode: "api-search", search: true,
  maxOutputTokens: null, temperature: null, nativeCitations: true,
  endpoint: "v2/gen/search", tool: "generative-search", toolChoice: "not-applicable", maxToolCalls: null,
  requestedDocumentLanguage: "ru", searchFilters: [{ lang: "ru" }], getPartialResults: false,
  enableRichStructuredAnswer: true, fixMisspell: false, enableNrfmDocs: false,
  session: "stateless", store: null, userLocation: null, systemPromptMode: "unsupported",
  consumerEquivalence: "unverified", responseDialectVersion: "yandex-gen-search-final-json-v1",
  reserveUsd: 0.10, minimumRequestIntervalMs: 1100,
} as const
export const YANDEX_SEARCH_MEASUREMENT_CONFIG = {
  YANDEX_SEARCH_BE_RU: { ...yandexBase, requestedLocale: "ru-BY", searchType: "SEARCH_TYPE_BE" },
  YANDEX_SEARCH_RU_RU: { ...yandexBase, requestedLocale: "ru-RU", searchType: "SEARCH_TYPE_RU" },
} as const
export type YandexSearchPlatform = keyof typeof YANDEX_SEARCH_MEASUREMENT_CONFIG
export const SEARCH_MEASUREMENT_CONFIG = { ...OPENAI_SEARCH_MEASUREMENT_CONFIG, ...YANDEX_SEARCH_MEASUREMENT_CONFIG }
export type SearchPlatform = keyof typeof SEARCH_MEASUREMENT_CONFIG
export function isSearchPlatform(platform: string): platform is SearchPlatform {
  return Object.hasOwn(SEARCH_MEASUREMENT_CONFIG, platform)
}
