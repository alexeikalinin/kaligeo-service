import {BY_PRICES} from "./billing/prices"
export type Tier = "BASIC" | "STANDARD" | "ADVANCED"
  | "MONITOR_START" | "MONITOR_PRO" | "MONITOR_AGENT"

export type RecurringFrequency = "weekly" | "monthly" | "quarterly"

export interface TierConfig {
  displayName: string // Базовый / Стандарт / Продвинутый / …
  positioning: string // Разовый аудит / Подписка
  queryCount: number
  platforms: string[]
  hasPdf: boolean
  hasActionPlan: boolean // План внедрения 30/60/90; адресные evidence-actions доступны и в BASIC.
  hasCompetitorMatrix: boolean
  hasPostAuditChat: boolean
  chatMessageLimit: number // per completed report for 30 days
  hasAnalysisAgent: boolean
  hasContentAgent: boolean
  hasReportRegeneration: boolean
  hasWebsiteFix: boolean // Google Stitch — 1 страница
  hasComparison: boolean // сравнительный анализ с предыдущим аудитом
  hasHistoricalTrends: boolean // график динамики по нескольким аудитам
  hasRagSources: boolean // RAG Source Attribution tab
  hasShareOfVoice: boolean // SoV & Competitive Positioning вкладка
  hasBenchmark: boolean // сравнение score с медианой по нише (benchmark-agent)
  hasMonitoringAlerts: boolean // spot-check + email-алерты при падении (monitoring-agent)
  recurringFrequencies: RecurringFrequency[] // доступные частоты повторных аудитов
  priorityHours: number // SLA в часах
  isSubscription: boolean // подписочная модель (авто-повторные аудиты)
  priceRub: number | null // цена в рублях (null = кастомный/enterprise)
  priceLabel: string // отображаемая цена (RUB)
  priceLabelByn: string // отображаемая цена (BYN, для kaligeo.by)
}

export const TIER_CONFIG: Record<Tier, TierConfig> = {
  BASIC: {
    displayName: "Базовый",
    positioning: "Разовый аудит",
    queryCount: 15,
    platforms: ["CHATGPT", "GEMINI", "YANDEXGPT"],
    hasPdf: true,
    hasActionPlan: false,
    hasCompetitorMatrix: true,
    hasPostAuditChat: true,
    chatMessageLimit: 5,
    hasAnalysisAgent: false,
    hasContentAgent: false,
    hasReportRegeneration: false,
    hasWebsiteFix: false,
    hasComparison: false,
    hasHistoricalTrends: false,
    hasRagSources: false,
    hasShareOfVoice: false,
    hasBenchmark: false,          // нет истории для сравнения на базовом
    hasMonitoringAlerts: false,   // алерты — только в подписке
    recurringFrequencies: [],
    priorityHours: 48,
    isSubscription: false,
    priceRub: 4900,
    priceLabel: "4 900 ₽",
    priceLabelByn: "149 BYN",
  },
  STANDARD: {
    displayName: "Стандарт",
    positioning: "Разовый аудит",
    queryCount: 30,
    platforms: ["CHATGPT", "GEMINI", "YANDEXGPT", "CLAUDE", "PERPLEXITY", "DEEPSEEK"],
    hasPdf: true,
    hasActionPlan: true,
    hasCompetitorMatrix: true,
    hasPostAuditChat: true,
    chatMessageLimit: 15,
    hasAnalysisAgent: false,
    hasContentAgent: false,
    hasReportRegeneration: false,
    hasWebsiteFix: false,
    hasComparison: true,
    hasHistoricalTrends: true,
    hasRagSources: true,
    hasShareOfVoice: true,
    hasBenchmark: true,           // STANDARD+ получают перцентиль по нише
    hasMonitoringAlerts: false,   // алерты — только в подписке
    recurringFrequencies: ["monthly", "quarterly"],
    priorityHours: 48,
    isSubscription: false,
    priceRub: 13900,
    priceLabel: "13 900 ₽",
    priceLabelByn: "449 BYN",
  },
  ADVANCED: {
    displayName: "Продвинутый",
    positioning: "Разовый аудит",
    queryCount: 50,
    platforms: ["CHATGPT", "GEMINI", "YANDEXGPT", "CLAUDE", "PERPLEXITY", "DEEPSEEK", "GIGACHAT", "ALISA", "GROK"],
    hasPdf: true,
    hasActionPlan: true,
    hasCompetitorMatrix: true,
    hasPostAuditChat: true,
    chatMessageLimit: 50,
    hasAnalysisAgent: true,
    hasContentAgent: true,
    hasReportRegeneration: true,
    hasWebsiteFix: true,
    hasComparison: true,
    hasHistoricalTrends: true,
    hasRagSources: true,
    hasShareOfVoice: true,
    hasBenchmark: true,
    hasMonitoringAlerts: false,   // алерты — только в подписке
    recurringFrequencies: ["weekly", "monthly", "quarterly"],
    priorityHours: 24,
    isSubscription: false,
    priceRub: 27900,
    priceLabel: "27 900 ₽",
    priceLabelByn: BY_PRICES.ADVANCED+" BYN",
  },
  // ── Подписочные тарифы (мониторинг) ──────────────────────────────────────────
  MONITOR_START: {
    displayName: "Мониторинг Старт",
    positioning: "Подписка",
    // = BASIC-уровень, но периодический. Те же 3 платформы и PDF.
    queryCount: 15,
    platforms: ["CHATGPT", "GEMINI", "YANDEXGPT"],
    hasPdf: true,
    hasActionPlan: false,
    hasCompetitorMatrix: true,
    hasPostAuditChat: true,
    chatMessageLimit: 5,
    hasAnalysisAgent: false,
    hasContentAgent: false,
    hasReportRegeneration: false,
    hasWebsiteFix: false,
    hasComparison: true,          // delta к прошлому аудиту — ключевая ценность подписки
    hasHistoricalTrends: true,
    hasRagSources: false,
    hasShareOfVoice: false,
    hasBenchmark: false,          // как BASIC — без нишевого бенчмарка
    hasMonitoringAlerts: true,    // spot-check + email-алерты — ядро подписки
    recurringFrequencies: ["monthly"],
    priorityHours: 48,
    isSubscription: true,
    priceRub: 2990,
    priceLabel: "2 990 ₽/мес",
    priceLabelByn: "99 BYN/мес",
  },
  MONITOR_PRO: {
    displayName: "Мониторинг Про",
    positioning: "Подписка",
    // = STANDARD-уровень, но периодический. 6 платформ, PDF, план.
    queryCount: 30,
    platforms: ["CHATGPT", "GEMINI", "YANDEXGPT", "CLAUDE", "PERPLEXITY", "DEEPSEEK"],
    hasPdf: true,
    hasActionPlan: true,
    hasCompetitorMatrix: true,
    hasPostAuditChat: true,
    chatMessageLimit: 20,
    hasAnalysisAgent: false,
    hasContentAgent: false,
    hasReportRegeneration: false,
    hasWebsiteFix: false,
    hasComparison: true,
    hasHistoricalTrends: true,
    hasRagSources: true,
    hasShareOfVoice: true,
    hasBenchmark: true,           // как STANDARD — нишевый бенчмарк включён
    hasMonitoringAlerts: true,
    recurringFrequencies: ["monthly"],
    priorityHours: 48,
    isSubscription: true,
    priceRub: 9990,
    priceLabel: "9 990 ₽/мес",
    priceLabelByn: "399 BYN/мес",
  },
  MONITOR_AGENT: {
    displayName: "Мониторинг Агент",
    positioning: "Подписка",
    // = ADVANCED-уровень, но периодический. Все 9 платформ + все AI-агенты.
    queryCount: 50,
    platforms: ["CHATGPT", "GEMINI", "YANDEXGPT", "CLAUDE", "PERPLEXITY", "DEEPSEEK", "GIGACHAT", "ALISA", "GROK"],
    hasPdf: true,
    hasActionPlan: true,
    hasCompetitorMatrix: true,
    hasPostAuditChat: true,
    chatMessageLimit: 60,
    hasAnalysisAgent: true,
    hasContentAgent: true,
    hasReportRegeneration: true,
    hasWebsiteFix: true,
    hasComparison: true,
    hasHistoricalTrends: true,
    hasRagSources: true,
    hasShareOfVoice: true,
    hasBenchmark: true,
    hasMonitoringAlerts: true,
    recurringFrequencies: ["monthly"],   // еженедельно убрано — иначе дешевле разового
    priorityHours: 24,
    isSubscription: true,
    priceRub: 19990,
    priceLabel: "19 990 ₽/мес",
    priceLabelByn: BY_PRICES.MONITOR_AGENT+" BYN/мес",
  },
}

export function getTierConfig(tier: Tier): TierConfig {
  return TIER_CONFIG[tier]
}

export function canUsePdf(tier: Tier) {
  return TIER_CONFIG[tier].hasPdf
}

export function canUsePostAuditChat(tier: Tier) {
  return TIER_CONFIG[tier].hasPostAuditChat
}

export function getChatLimit(tier: Tier) {
  return TIER_CONFIG[tier].chatMessageLimit
}

export function isChatLimitReached(tier: Tier, used: number) {
  const limit = getChatLimit(tier)
  return used >= limit
}

export function getPlatformsForTier(tier: Tier) {
  return TIER_CONFIG[tier].platforms
}

export function getQueryCountForTier(tier: Tier) {
  return TIER_CONFIG[tier].queryCount
}

export function getAvailableFrequencies(tier: Tier): RecurringFrequency[] {
  return TIER_CONFIG[tier].recurringFrequencies
}

export function hasHistoricalTrends(tier: Tier) {
  return TIER_CONFIG[tier].hasHistoricalTrends
}

export function hasRagSources(tier: Tier) {
  return TIER_CONFIG[tier].hasRagSources
}

export function hasShareOfVoice(tier: Tier) {
  return TIER_CONFIG[tier].hasShareOfVoice
}

export function isSubscriptionTier(tier: Tier) {
  return TIER_CONFIG[tier].isSubscription
}

export function getTierPrice(tier: Tier): string {
  return TIER_CONFIG[tier].priceLabel
}

/** Возвращает базовый тир для подписочных (для пайплайна) */
export function getBaseTier(tier: Tier): "BASIC" | "STANDARD" | "ADVANCED" {
  if (tier === "MONITOR_START") return "BASIC"
  if (tier === "MONITOR_PRO") return "STANDARD"
  if (tier === "MONITOR_AGENT") return "ADVANCED"
  return tier
}

/** Все тиры, которые имеют доступ к уровню STANDARD или выше */
export function isStandardOrAbove(tier: Tier) {
  return ["STANDARD", "ADVANCED", "MONITOR_PRO", "MONITOR_AGENT"].includes(tier)
}

/** Все тиры, которые имеют доступ к уровню ADVANCED */
export function isAdvancedOrAbove(tier: Tier) {
  return ["ADVANCED", "MONITOR_AGENT"].includes(tier)
}

/** Нишевый бенчмарк (сравнение score с медианой по нише) */
export function hasBenchmark(tier: Tier) {
  return TIER_CONFIG[tier].hasBenchmark
}

/** Мониторинг-алерты: spot-check + email при падении видимости */
export function hasMonitoringAlerts(tier: Tier) {
  return TIER_CONFIG[tier].hasMonitoringAlerts
}
