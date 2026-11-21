import { createHash } from "node:crypto"

export const MODEL_IDENTITY_POLICY = "reported-model-v1"
interface Observation {
  platform: string
  query: string
  trial?: number
  runKey?: string
  status: string
  sourceEvidence: unknown
}
export interface ModelIdentity {
  version: typeof MODEL_IDENTITY_POLICY
  passportHash: string
  panelHash: string
  platforms: {
    platform: string
    expected: number
    reported: number
    missing: number
    unknown: number
    duplicates: number
    models: string[]
    state: "reported" | "unknown" | "mixed"
  }[]
}
export function reportedModel(evidence: unknown): string | null {
  const value = (evidence as { responseMetadata?: { resolvedModel?: unknown } } | null)?.responseMetadata?.resolvedModel
  return typeof value === "string" && value.trim() ? value.trim() : null
}
const panelHash = (queries: string[]) => createHash("sha256").update(JSON.stringify(queries)).digest("hex")
/** One trial/run only. Technical retries, other queries and monitoring must not enter this summary. */
export function summarizeModelIdentity(platforms: string[], queries: string[], passportHash: string, observations: Observation[], trial = 0, runKey = "audit"): ModelIdentity {
  const panel = [...new Set(queries)]
  return {
    version: MODEL_IDENTITY_POLICY, passportHash, panelHash: panelHash(queries),
    platforms: [...new Set(platforms)].sort().map(platform => {
      let reported = 0, missing = 0, unknown = 0, duplicates = 0
      const models = new Set<string>()
      for (const query of panel) {
        const rows = observations.filter(r => r.platform === platform && r.query === query && (r.trial ?? 0) === trial && (r.runKey ?? "audit") === runKey && r.status === "COMPLETED")
        if (!rows.length) { missing++; continue }
        if (rows.length !== 1) { duplicates++; continue }
        const model = reportedModel(rows[0].sourceEvidence)
        if (model) { reported++; models.add(model) } else unknown++
      }
      return { platform, expected: panel.length, reported, missing, unknown, duplicates, models: [...models].sort(),
        state: models.size > 1 ? "mixed" : panel.length > 0 && reported === panel.length ? "reported" : "unknown" }
    }),
  }
}
/** Validate both the scope and the counters before using a saved JSON projection as a gate. */
export function readModelIdentity(snapshot: unknown, passportHash: string, platforms: string[], queries: string[]): ModelIdentity | null {
  const s = (snapshot as { modelIdentity?: ModelIdentity } | null)?.modelIdentity
  if (s?.version !== MODEL_IDENTITY_POLICY || s.passportHash !== passportHash || s.panelHash !== panelHash(queries) || !Array.isArray(s.platforms)) return null
  const expected = [...new Set(platforms)].sort()
  if (!expected.length || new Set(queries).size !== queries.length || !queries.length || s.platforms.length !== expected.length) return null
  for (const [i, platform] of expected.entries()) {
    const p = s.platforms[i]
    if (!p || p.platform !== platform || p.expected !== queries.length || !Array.isArray(p.models) || p.models.some(m => typeof m !== "string" || !m.trim() || m !== m.trim()) || new Set(p.models).size !== p.models.length) return null
    if ([p.reported, p.missing, p.unknown, p.duplicates].some(n => !Number.isInteger(n) || n < 0) || p.reported + p.missing + p.unknown + p.duplicates !== p.expected) return null
    const state = p.models.length > 1 ? "mixed" : p.reported === p.expected && p.models.length === 1 ? "reported" : "unknown"
    if (p.state !== state || p.models.length > p.reported) return null
  }
  return s
}
export function sameReportedModels(a: ModelIdentity | null, b: ModelIdentity | null): boolean {
  return !!a && !!b && a.platforms.length === b.platforms.length && a.platforms.every((p, i) => {
    const q = b.platforms[i]
    return p.state === "reported" && q.state === "reported" && p.platform === q.platform && p.models[0] === q.models[0]
  })
}
export function modelIdentityNotes(snapshot: unknown): string[] {
  const s = (snapshot as { modelIdentity?: ModelIdentity } | null)?.modelIdentity
  if (s?.version !== MODEL_IDENTITY_POLICY || !Array.isArray(s.platforms)) return ["Модель из ответов не сведена в проверенный паспорт наблюдений. Совместимость фактических моделей между замерами не подтверждена."]
  return [
    ...s.platforms.map(p => `${p.platform}: идентификатор модели из ответа — ${Array.isArray(p.models) && p.models.length ? p.models.join(", ") : "не сообщён"}; получен для ${p.reported}/${p.expected} ответов; отсутствуют ${p.missing}, без имени модели ${p.unknown}, неоднозначные ${p.duplicates}. ${p.state === "mixed" ? "Обнаружена смесь моделей; сравнение динамики запрещено." : p.state === "unknown" ? "Идентичность модели не подтверждена; сравнение динамики запрещено." : "Для сравнения требуется такой же идентификатор в другом замере."}`),
    "Идентификатор сообщён провайдером: его совпадение не доказывает неизменность весов модели за алиасом. Фактическая версия весов, география и provider defaults могут оставаться неизвестными.",
  ]
}
