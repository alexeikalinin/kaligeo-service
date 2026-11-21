import { SEARCH_AI_CLIENTS as OPENAI_SEARCH_AI_CLIENTS } from "./openai-search"
import { YANDEX_SEARCH_AI_CLIENTS } from "./yandex-search"
import type { SearchPlatform } from "./search-config"
import type { AIClient } from "./types"
/** Deliberately separate from production AI_CLIENTS/Prisma Platform. */
export const SEARCH_AI_CLIENTS: Record<SearchPlatform, AIClient> = {
  ...OPENAI_SEARCH_AI_CLIENTS, ...YANDEX_SEARCH_AI_CLIENTS,
}
