import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { getClientSession } from "@/lib/client-session"
import { marketFromHost } from "@/lib/market"
import { originOf, standaloneSite, type Snapshot } from "@/lib/search/stats"
import { sample, analyse } from "@/lib/search/editor"
import { baselineContent, reviseContent } from "@/lib/implementation/content-check"
import {
  enabled,
  planSchema,
  planTask,
  readJournal,
  updateTaskSchema,
  recheckSchema,
} from "@/lib/implementation/journal"
export const maxDuration = 120
const link = z.string().url().max(2048)
const action = z
  .object({ operation: z.literal("analyse"), url: link, peers: z.array(link).max(2) })
  .strict()
  .or(planSchema)
  .or(updateTaskSchema)
  .or(recheckSchema)
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status })
export async function POST(req: NextRequest) {
  const clientId = await getClientSession()
  if (!clientId || req.headers.get("origin") !== new URL(req.url).origin) return fail("Нет доступа", 403)
  const market = marketFromHost(req.headers.get("host"))
  const data = z
    .object({ job: z.string().max(2048), input: action })
    .strict()
    .safeParse(await req.json().catch(() => null))
  if (!data.success) return fail("Проверьте адреса и поля формы.")
  const { job, input } = data.data
  const standalone = standaloneSite(job)
  const audit = standalone
    ? null
    : await prisma.auditJob.findFirst({
        where: { id: job, market, clientId, status: "COMPLETED" },
        select: { websiteUrl: true },
      })
  const site = standalone || (audit && originOf(audit.websiteUrl))
  if (!site) return fail("Нет доступа", 403)
  const key = { clientId, market, site }
  const connections = await prisma.searchConnection.findMany({
    where: { ...key, provider: { in: ["google", "yandex"] }, credential: { not: "" } },
    select: { snapshot: true, provider: true },
  })
  if (!audit && !connections.length) return fail("Подключите подтверждённый сайт.", 403)
  if (input.operation === "analyse") {
    if (!process.env.ANTHROPIC_API_KEY && !process.env.OPENAI_API_KEY) return fail("Анализ временно недоступен.", 503)
    const pages = [input.url, ...input.peers].map((u) => new URL(u))
    if (
      pages[0].origin !== site ||
      pages.some(
        (u) => u.search || u.hash || u.port || u.username || u.password || !/^https?:$/.test(u.protocol),
      ) ||
      new Set(pages.map((u) => u.hostname.replace(/^www\./, ""))).size !== pages.length
    )
      return fail("Укажите свою страницу и разные внешние сайты без параметров.")
    // Atomic reservation across all domains for this account, reset at UTC midnight.
    const day = new Date().toISOString().slice(0, 10)
    const reserved =
      await prisma.$executeRaw`INSERT INTO "SearchConnection" ("clientId",market,site,provider,credential,property,snapshot,"syncedAt")
 VALUES (${clientId},${market},'','editor-quota','',${day},'{"count":1}'::jsonb,NOW())
 ON CONFLICT ("clientId",market,site,provider) DO UPDATE SET property=EXCLUDED.property,
 snapshot=jsonb_build_object('count',CASE WHEN "SearchConnection".property=EXCLUDED.property THEN ("SearchConnection".snapshot->>'count')::int+1 ELSE 1 END),"syncedAt"=NOW()
 WHERE "SearchConnection".property<>EXCLUDED.property OR ("SearchConnection".snapshot->>'count')::int<5`
    if (!reserved) return fail("Сегодня использованы все 5 запусков. Новый лимит в 03:00 по Минску.", 429)
    const [own, ...peers] = await Promise.all(pages.map((u) => sample(u.href, u.origin).catch(() => null)))
    if (!own)
      return fail("Не удалось прочитать открытую страницу. Проверьте адрес, robots.txt и доступность HTML.")
    const available = peers.filter((p) => p !== null)
    if (peers.length && !available.length)
      return fail("Не удалось прочитать страницы конкурентов. Замените адреса или запустите без сравнения.")
    try {
      const result = await analyse([own, ...available])
      const snapshot = { ...result, skipped: input.peers.filter((_, i) => !peers[i]) }
      const id = { ...key, provider: "editor-draft" }
      const save = { snapshot, syncedAt: new Date() }
      await prisma.searchConnection.upsert({
        where: { clientId_market_site_provider: id },
        create: { ...id, ...save, property: site, credential: "" },
        update: save,
      })
      return NextResponse.json({ draft: result.draft, skipped: snapshot.skipped })
    } catch {
      return fail("Не удалось проверить текст и его источники. Попробуйте снова.", 502)
    }
  }
  if (!standalone || !enabled()) return fail("Журнал недоступен.", 403)
  const id = { ...key, provider: "site-journal" }
  const record = await prisma.searchConnection.findUnique({ where: { clientId_market_site_provider: id } })
  const j = readJournal(record?.snapshot)
  if (input.revision !== j.revision) return fail("Обновите журнал.", 409)
  const actor = "client:" + clientId
  let next
  try {
    if (input.operation === "plan") {
      if (input.source === "audit") return fail("Выберите аудит.")
      const s = connections.find((c) => c.provider === input.source)?.snapshot as Snapshot | undefined
      const row = s?.rows.find((r) => r.query === input.title)
      const baseline =
        s && row
          ? { start: s.start, end: s.end, clicks: row.clicks, impressions: row.impressions, manual: false }
          : undefined
      next = planTask(j, input, actor, site, baseline)
      await baselineContent(next.tasks[next.tasks.length - 1], input, site)
    } else next = await reviseContent(j, input, actor, site)
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Не удалось сохранить задачу.")
  }
  const write = { snapshot: JSON.parse(JSON.stringify(next)), syncedAt: new Date() }
  const changed = record
    ? await prisma.searchConnection.updateMany({
        where: { ...id, snapshot: { path: ["revision"], equals: j.revision } },
        data: write,
      })
    : await prisma.searchConnection.createMany({
        data: [{ ...id, ...write, credential: "", property: site }],
        skipDuplicates: true,
      })
  if (!changed.count) return fail("Журнал уже изменился. Обновите страницу.", 409)
  return NextResponse.json({ ok: true })
}
