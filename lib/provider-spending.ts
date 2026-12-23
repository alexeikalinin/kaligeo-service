import { prisma } from "./prisma"
import { projectedFunds } from "./provider-funding"
import type { Balance } from "./provider-reserve"

export async function spendingSinceCheck(
  rows: { platform: string; balance: Balance | null; at: Date | null }[],
) {
  const start = new Date(Date.now() - 30 * 86400000)
  const entries = await prisma.$queryRaw<
    { provider: string; day: string; cost: number | null; hold: number }[]
  >`
 SELECT e->>'provider' AS "provider",e->>'at' AS "day",(e->>'estimatedUsd')::float8 AS "cost",
 COALESCE((e->>'reservedUsd')::float8,0) AS "hold"
 FROM "AuditJob" a CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(a."aiUsage")='object' THEN a."aiUsage" ELSE '{}'::jsonb END) j(k,e)
 WHERE e->>'at'>=${start.toISOString()} AND e->>'at'<=${new Date().toISOString()}
 `
  return new Map(
    rows.map(({ platform, balance, at }) => {
      const current = at && at >= start
      const calls = entries.filter((e) => {
        const name = (e.provider ?? "").split(".")[0].toUpperCase()
        const id =
          (
            { OPENAI: "CHATGPT", ANTHROPIC: "CLAUDE", GOOGLE: "GEMINI", XAI: "GROK" } as Record<
              string,
              string
            >
          )[name] ?? name
        return (
          (id === platform ||
            (["YANDEXGPT", "ALISA"].includes(platform) && ["YANDEXGPT", "ALISA"].includes(id))) &&
          (!current || Date.parse(e.day) >= at.getTime())
        )
      })
      const spent = calls.reduce((n, c) => n + (c.cost ?? 0), 0)
      const hold = calls.reduce((n, c) => n + (c.cost == null ? c.hold : 0), 0)
      return [
        platform,
        {
          spent,
          hold,
          count: calls.length,
          current,
          estimate: current ? projectedFunds(balance, spent, hold) : null,
        },
      ]
    }),
  )
}
