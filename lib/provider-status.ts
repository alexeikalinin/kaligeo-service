import {TIER_CONFIG} from "./gates"
import { prisma } from "./prisma"
import { getActivePlatforms } from "./ai-clients"
import { reserveWarnings, type Balance } from "./provider-reserve"
import type { PlatformProbe } from "./ai-clients/preflight"

export async function providerStatus() {
  const active=getActivePlatforms()
  const platforms=TIER_CONFIG.ADVANCED.platforms
  const rows = await prisma.$queryRaw<
    Array<{ kind: string; platform: string; createdAt: Date; payload: Balance & { result?: PlatformProbe } }>
  >`
 SELECT DISTINCT ON (kind, platform) * FROM (
 SELECT CASE WHEN kind='provider-failure' THEN 'platform-preflight' ELSE kind END AS kind, "createdAt", id, payload, COALESCE(payload->>'platform',payload->'result'->>'platform') AS platform
 FROM "ServiceInquiry" WHERE kind IN ('provider-balance','platform-preflight','provider-failure')
 ) AS checks ORDER BY kind,platform,"createdAt" DESC,id DESC`
  return platforms
    .map((platform) => {
      const saved = rows.find((r) => r.kind === "provider-balance" && r.platform === platform)
      const probe = rows.find((r) => r.kind === "platform-preflight" && r.platform === platform)?.payload
        .result
      const balance = saved?.payload ?? null,
        at = saved?.createdAt ?? null
      const connected=probe?probe.status==="ok"&&Date.parse(probe.checkedAt)>Date.now()-86400000:active.includes(platform)
      return { platform, connected,balance, at, probe, warnings: [...(!probe&&!connected?["Проверьте доступ через обработчик"]:[]),...reserveWarnings(balance, at, probe)] }
    })
    .sort((a, b) => b.warnings.length - a.warnings.length)
}
