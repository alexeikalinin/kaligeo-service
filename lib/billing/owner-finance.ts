import { tariffMinor } from "./prices"
export type Reconciliation = {
  received?: number
  ai?: number
  fees?: number
  other?: number
  refund?: number
  fx?: number
}
type Order = {
  tier: string
  market: string
  paidAt: Date | null
  quotedMinor?: number | null
  ownerCosts?: unknown
  aiUsage?: unknown
  status: string
}
const valid = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
export function parseCosts(data: FormData) {
  const result: Reconciliation = {}
  for (const key of ["received", "ai", "fees", "other", "refund", "fx"] as const) {
    const raw = String(data.get(key) ?? "")
      .trim()
      .replace(",", ".")
    if (!raw) continue
    if (
      !(key === "fx" ? /^\d{1,5}(\.\d{1,6})?$/ : /^\d{1,8}(\.\d{1,2})?$/).test(raw) ||
      (key === "fx" && Number(raw) <= 0)
    )
      throw Error("Проверьте суммы и курс")
    result[key] = key === "fx" ? Number(raw) : Math.round(Number(raw) * 100)
  }
  return result
}
export function usageTotals(ledger: unknown) {
  const entries = ledger && typeof ledger === "object" ? Object.values(ledger) : []
  const chat={calls:0,known:0,unknown:0}
  const providers = new Map<string, { calls: number; known: number; unknown: number }>()
  let known = 0,
    unknown = 0,
    reserve = 0,
    unbounded = 0
  for (const e of entries) {
    if(e?.stage==="report-chat"){chat.calls++;if(valid(e.estimatedUsd))chat.known+=e.estimatedUsd;else chat.unknown++}
    const provider = typeof e?.provider === "string" ? e.provider : "Без провайдера"
    const row = providers.get(provider) ?? { calls: 0, known: 0, unknown: 0 }
    row.calls++
    if (valid(e?.estimatedUsd)) row.known += e.estimatedUsd
    else row.unknown++
    providers.set(provider, row)
    if (valid(e?.estimatedUsd)) known += e.estimatedUsd
    else {
      unknown++
      if (valid(e?.reservedUsd) && e.reservedUsd > 0) reserve += e.reservedUsd
      else unbounded++
    }
  }
  return { chat, providers: [...providers], calls: entries.length, known, unknown, reserve, unbounded }
}
export function economics(job: Order, defaultRate?: number) {
  const costs = (job.ownerCosts ?? {}) as Reconciliation
  const usage = usageTotals(job.aiUsage)
  const fx = costs.fx ?? defaultRate
  const received = job.paidAt ? (costs.received ?? job.quotedMinor ?? null) : null
  const revenue = received === null ? null : received - (costs.refund ?? 0)
  const ai =
    costs.ai ??
    (usage.calls && !usage.unknown && valid(fx) && fx > 0 ? Math.round(usage.known * fx * 100) : null)
  const cost = ai === null ? null : ai + (costs.fees ?? 0) + (costs.other ?? 0)
  const profit = cost === null || revenue === null ? null : revenue - cost
  const scenario =
    profit === null && usage.calls && !usage.unbounded && valid(fx) && fx > 0 && revenue !== null
      ? revenue -
        Math.round((usage.known + usage.reserve) * fx * 100) -
        (costs.fees ?? 0) -
        (costs.other ?? 0)
      : null
  return {
    usage,
    fx,
    received,
    revenue,
    ai,
    cost,
    profit,
    scenario,
    tariff: tariffMinor(job.tier, job.market),
    reconciled:
      job.status === "COMPLETED" &&
      costs.ai !== undefined &&
      costs.fees !== undefined &&
      costs.other !== undefined &&
      costs.refund !== undefined &&
      revenue !== null,
  }
}
export function totals(rows: ReturnType<typeof economics>[]) {
  const sum = (field: "revenue" | "cost" | "profit") =>
    rows.some((r) => r[field] === null) ? null : rows.reduce((n, r) => n + (r[field] ?? 0), 0)
  const revenue = sum("revenue"),
    profit = sum("profit")
  return {
    revenue,
    cost: sum("cost"),
    profit,
    margin:
      profit !== null && revenue !== null && revenue > 0 ? Math.round((1000 * profit) / revenue) / 10 : null,
    missing: rows.filter((r) => r.profit === null).length,
    unverified: rows.filter((r) => !r.reconciled).length,
  }
}
export const money = (minor: number | null, market: string) =>
  minor === null
    ? "—"
    : (minor / 100).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      " " +
      (market === "by" ? "BYN" : "RUB")
