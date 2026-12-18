import { isSearchPlatform, SEARCH_MEASUREMENT_CONFIG } from "./search-config"
import { AUDIT_SYSTEM_PROMPT } from "./types"
/** Actual adapter configuration. This describes requests, not consumer app behaviour. */
export const MEASUREMENT_CONFIG_VERSION = "api-modes-v2"
export const MEASUREMENT_CONFIG = {
  CHATGPT: { provider: "OpenAI", model: "gpt-4o", mode: "api-model", search: false, maxOutputTokens: 1000, temperature: null, nativeCitations: false },
  CLAUDE: { provider: "Anthropic", model: "claude-haiku-4-5-20251001", mode: "api-model", search: false, maxOutputTokens: 1000, temperature: null, nativeCitations: false },
  GEMINI: { provider: "Google", model: "gemini-2.5-flash", mode: "api-model", search: false, maxOutputTokens: 2048, temperature: null, nativeCitations: false },
  PERPLEXITY: { provider: "Perplexity", model: "sonar", mode: "api-search", search: true, maxOutputTokens: 1000, temperature: null, nativeCitations: true },
  DEEPSEEK: { provider: "DeepSeek", model: "deepseek-chat", mode: "api-model", search: false, maxOutputTokens: 1000, temperature: null, nativeCitations: false },
  YANDEXGPT: { provider: "Yandex relay", model: "yandexgpt", mode: "api-model", search: false, maxOutputTokens: 1000, temperature: 0.3, nativeCitations: false },
  ALISA: { provider: "Yandex relay", model: "yandexgpt-lite", mode: "api-model", search: false, maxOutputTokens: 1000, temperature: 0.4, nativeCitations: false },
  GIGACHAT: { provider: "Sber", model: "GigaChat-2", mode: "api-model", search: false, maxOutputTokens: 1000, temperature: 0.3, nativeCitations: false },
  GROK: { provider: "xAI", model: "grok-3", mode: "api-model", search: false, maxOutputTokens: 1000, temperature: null, nativeCitations: false },
} as const
export type MeasuredPlatform = keyof typeof MEASUREMENT_CONFIG
export function measurementConfig(platform: string) {
  if (isSearchPlatform(platform)) return SEARCH_MEASUREMENT_CONFIG[platform]
  if (!Object.hasOwn(MEASUREMENT_CONFIG, platform)) throw new Error(`Unknown measured platform: ${platform}`)
  return MEASUREMENT_CONFIG[platform as MeasuredPlatform]
}

export function measurementSystemPrompt(platform: string) {
  const config = measurementConfig(platform)
  if ("systemPromptMode" in config && config.systemPromptMode === "unsupported") return ""
  return AUDIT_SYSTEM_PROMPT + ("systemPromptSuffix" in config ? `\n${config.systemPromptSuffix}` : "")
}
