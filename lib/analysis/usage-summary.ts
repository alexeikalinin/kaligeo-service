export type UsageLine = {
  stage: string
  model: string
  state: string
  estimatedUsd: number | null
  reservedUsd: number
  inputTokens?: number
  outputTokens?: number
  fallbackFrom?: string
}
export function usageSummary(entries: UsageLine[], budget: number | null) {
  let known = 0,
    held = 0,
    unknown = 0,
    backups = 0,
    failed = 0
  for (const e of entries) {
    if (e.fallbackFrom) backups++
    if (e.state === "failed") failed++
    if (e.estimatedUsd != null && Number.isFinite(e.estimatedUsd) && e.estimatedUsd >= 0)
      known += e.estimatedUsd
    else {
      unknown++
      if (Number.isFinite(e.reservedUsd) && e.reservedUsd > 0) held += e.reservedUsd
    }
  }
  const total = known + held
  const remaining = budget === null ? null : Math.max(0, budget - total)
  const warning =
    budget === null
      ? "Без лимита"
      : total >= budget
        ? "Бюджет исчерпан"
        : total >= budget * 0.8
          ? "Использовано ≥ 80%"
          : ""
  return { known, held, unknown, backups, failed, remaining, warning }
}
