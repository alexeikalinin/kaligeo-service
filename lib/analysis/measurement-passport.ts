import { panelCoverageNotes } from "./panel-coverage"
import { factsNotes } from "./fact-metrics"
import { renderedAuditNotes } from "./rendered-content-audit"
import { searchPilotNotes } from "./search-pilot-summary"
import { MODEL_IDENTITY_POLICY, modelIdentityNotes } from "./model-identity"
import { technicalAuditNotes } from "./technical-site-audit"
import { entitySoVNotes } from "./entity-share-of-voice"
import { recommendationNotes } from "./recommendation-metrics"
import { repeatNotes } from "./repeat-panel"
import { citationMetricNotes } from "./citation-metrics"
import { createHash } from "node:crypto"
import { MEASUREMENT_CONFIG_VERSION, measurementConfig, measurementSystemPrompt } from "../ai-clients/measurement-config"
import { AUDIT_SYSTEM_PROMPT } from "../ai-clients/types"
export function createMeasurementPassport(platforms: string[], queries: string[]) {
  const contract = {
    version: "measurement-passport-v1", configVersion: MEASUREMENT_CONFIG_VERSION,
    systemPromptHash: createHash("sha256").update(AUDIT_SYSTEM_PROMPT).digest("hex"),
    panelHash: createHash("sha256").update(JSON.stringify(queries)).digest("hex"),
    surfaces: [...new Set(platforms)].sort().map(platform => {
      const config=measurementConfig(platform)
      return { platform,...config,...("requestedLocale" in config?{appliedSystemPromptHash:createHash("sha256").update(measurementSystemPrompt(platform)).digest("hex"),systemPromptApplication:"systemPromptMode" in config&&config.systemPromptMode==="unsupported"?"unsupported":"applied"}:{}),resolvedModel:null,actualGeo:null,locale:null }
    }),
    responsePolicyVersion: "provider-completeness-v2",
    modelIdentityPolicy: MODEL_IDENTITY_POLICY,
    repetitions: 1, sampling: "one-answer-per-question-platform",
  }
  return { ...contract, hash: createHash("sha256").update(JSON.stringify(contract)).digest("hex"), recordedAt: new Date().toISOString() }
}
export type MeasurementPassport = ReturnType<typeof createMeasurementPassport>
export function readMeasurementPassport(snapshot: unknown): MeasurementPassport | null {
  const value = (snapshot as { measurementPassport?: MeasurementPassport } | null)?.measurementPassport
  return value?.version === "measurement-passport-v1" && typeof value.hash === "string" && Array.isArray(value.surfaces) ? value : null
}
/** Shared text for UI and every export. Never infer historical models from today's config. */
export function measurementNotes(snapshot: unknown, overrides?:{facts?:string[];questionCoverage?:string[];recommendation?:string[];citations?:string[];entitySoV?:string[]}): string[] {
  const p = readMeasurementPassport(snapshot)
  const auxiliary=[...(overrides?.questionCoverage??panelCoverageNotes(snapshot)),...(overrides?.facts??factsNotes(snapshot)),...renderedAuditNotes(snapshot)]
  if (!p) return [...auxiliary,...technicalAuditNotes(snapshot),"Паспорт исторического измерения не сохранён: модель, режим поиска и фактическая география не подтверждены.", ...(overrides?.citations??citationMetricNotes(snapshot))]
  return [
    ...auxiliary,
    ...technicalAuditNotes(snapshot),
    ...searchPilotNotes(snapshot),
    ...(overrides?.entitySoV??entitySoVNotes(snapshot)),
    ...(overrides?.recommendation??recommendationNotes(snapshot)),
    ...repeatNotes(snapshot),
    ...(overrides?.citations??citationMetricNotes(snapshot)),
    ...modelIdentityNotes(snapshot),
    `Паспорт: ${p.version}; конфигурация ${p.configVersion}; ${p.hash}.`,
    ...p.surfaces.map(s => `${s.platform}: ${s.provider}, запрошенная модель ${s.model??"не управляется/не раскрывается API"}; ${s.search ? "API с поиском" : "API без поиска"}; native citations: ${s.nativeCitations ? "поддерживаются" : "не поддерживаются"}; лимит ${s.maxOutputTokens===null?"не управляется API":s.maxOutputTokens??"не сохранён"} токенов; temperature ${s.temperature===undefined?"не сохранена":s.temperature===null?"не задана (default провайдера неизвестен)":s.temperature}.`),
    ...p.surfaces.flatMap(s => "requestedLocale" in s ? [`${s.platform}: запрошенные язык ${s.requestedLocale}, приблизительное местоположение ${JSON.stringify(s.userLocation)}; сессия ${s.session}, tool choice ${s.toolChoice}, лимит tool calls ${s.maxToolCalls??"не применим"}; системная инструкция ${s.systemPromptApplication??"не сохранено"}, applied prompt hash ${s.appliedSystemPromptHash??"не сохранён"}. Фактическая локализация и эквивалентность consumer search не подтверждены.`] : []),
    "Паспорт содержит запрошенную модель; фактическая версия может быть сохранена в журнале отдельного ответа. Фактическая география и locale ответа не подтверждены. География в вопросе не равна геолокации поиска.",
    "Одна проба на вопрос и режим. Это выборка API-ответов, соответствие пользовательским ChatGPT Search, AI Overviews и Поиску с Алисой не установлено.",
  ]
}
