type Signal = { platform: string; reason?: string; status?: string }
export function fundingBlocks(rows: Signal[]) {
  return [
    ...new Set(
      rows
        .filter((r) => r.status !== "ok" && (r.reason === "payment" || r.reason === "quota"))
        .map((r) => r.platform),
    ),
  ]
}
export function projectedFunds(
  balance: { amount: number; currency: string; threshold: number } | null,
  spent: number,
  uncertain: number,
) {
  if (
    !balance ||
    balance.currency !== "USD" ||
    ![spent, uncertain].every((n) => Number.isFinite(n) && n >= 0)
  )
    return null
  const remaining = Math.max(0, balance.amount - spent - uncertain)
  return { remaining, low: remaining <= balance.threshold }
}
// Recheck only refused providers. Never accept a missing probe as proof of funding.
export async function awaitFunding<T extends Signal>(
  initial: T[],
  pause: (blocked: string[], round: number) => Promise<void>,
  probe: (blocked: string[]) => Promise<T[]>,
) {
  let results = initial
  for (let round = 0; ; round++) {
    const blocked = fundingBlocks(results)
    if (!blocked.length) return results
    await pause(blocked, round)
    const fresh = await probe(blocked)
    results = results.map((r) =>
      blocked.includes(r.platform) ? (fresh.find((p) => p.platform === r.platform) ?? r) : r,
    )
  }
}
