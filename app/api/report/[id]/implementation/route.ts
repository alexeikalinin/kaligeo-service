import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { prisma } from "@/lib/prisma"
import { getClientSession } from "@/lib/client-session"
import { questionBaseline } from "@/lib/implementation/outcome"
import { originOf, type Snapshot } from "@/lib/search/stats"
import {
  recheckSchema,
  planSchema,
  planTask,
  enabled,
  readJournal,
  createTaskSchema,
  updateTaskSchema,
  verifyTaskSchema,
  createTask,
  updateTask,
} from "@/lib/implementation/journal"
import { assessImplementation, implementationBaselineFingerprint } from "@/lib/implementation/verification"
import type { TechnicalSiteAudit } from "@/lib/analysis/technical-site-audit"
import { Prisma } from "@prisma/client"
import { randomUUID } from "node:crypto"
import { inspectLanding, compare, recommend } from "@/lib/search/content"
export const maxDuration = 60
async function access(id: string) {
  const admin =
    !!process.env.ADMIN_SESSION_TOKEN &&
    (await cookies()).get("admin_session")?.value === process.env.ADMIN_SESSION_TOKEN
  const clientId =
    process.env.CLIENT_SESSION_SECRET || process.env.ADMIN_SESSION_TOKEN ? await getClientSession() : null
  const job = await prisma.auditJob.findUnique({
    where: { id },
    include: {
      report: true,
      queryResults: { select: { query: true, response: true, platform: true, createdAt: true } },
    },
  })
  if (!job || (!admin && (!clientId || job.clientId !== clientId))) return null
  return { job, actor: clientId && job.clientId === clientId ? `client:${clientId}` : "admin" }
}
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!enabled()) return NextResponse.json({ error: "Журнал ещё не включён." }, { status: 503 })
  const auth = await access((await params).id)
  if (!auth) return NextResponse.json({ error: "Нет доступа." }, { status: 403 })
  return NextResponse.json(
    readJournal((await prisma.implementationJournal.findUnique({ where: { jobId: auth.job.id } }))?.data),
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!enabled()) return NextResponse.json({ error: "Журнал ещё не включён." }, { status: 503 })
  if (req.headers.get("origin") !== new URL(req.url).origin)
    return NextResponse.json({ error: "Недопустимый источник запроса." }, { status: 403 })
  const auth = await access((await params).id)
  if (!auth) return NextResponse.json({ error: "Нет доступа." }, { status: 403 })
  if (auth.job.status !== "COMPLETED")
    return NextResponse.json({ error: "Дождитесь завершения аудита." }, { status: 409 })
  try {
    const body = await req.json()
    const input = planSchema
      .or(recheckSchema)
      .or(createTaskSchema)
      .or(updateTaskSchema)
      .or(verifyTaskSchema)
      .parse(body)
    const journal = readJournal(
      (await prisma.implementationJournal.findUnique({ where: { jobId: auth.job.id } }))?.data,
    )
    if (input.revision !== journal.revision)
      return NextResponse.json({ error: "Журнал изменился. Обновите страницу." }, { status: 409 })
    let next = journal
    if (input.operation === "plan") {
      let baseline
      if (input.source === "google" || input.source === "yandex") {
        if (!auth.job.clientId || auth.actor === "admin") throw Error("Откройте кабинет клиента.")
        const current = await prisma.searchConnection.findUnique({
          where: {
            clientId_market_site_provider: {
              clientId: auth.job.clientId,
              market: auth.job.market,
              site: originOf(auth.job.websiteUrl),
              provider: input.source,
            },
          },
          select: { snapshot: true },
        })
        const s = current?.snapshot as Snapshot | undefined
        const r = s?.rows.find((x) => x.query === input.title)
        if (s && r)
          baseline = {
            start: s.start,
            end: s.end,
            clicks: r.clicks,
            impressions: r.impressions,
            manual: !!s.manual,
          }
      }
      next = planTask(journal, input, auth.actor, auth.job.websiteUrl, baseline)
      if (input.source === "audit") {
        const ai = questionBaseline(auth.job, input.title)
        if (!ai)
          throw Error("Для проверки нужны полные ответы на исходный вопрос. Можно создать ручную задачу.")
        next.tasks[next.tasks.length - 1].aiBaseline = ai
      }
      const task = next.tasks[next.tasks.length - 1]
      const before = await inspectLanding(task.url, auth.job.websiteUrl, input.phrase)
      task.content = {
        before,
        phrase: input.phrase,
        check: input.phrase
          ? "phrase"
          : input.source === "manual"
            ? undefined
            : recommend(before, task.title).check,
      }
    } else if (input.operation === "create") {
      const audit = (auth.job.analysisSnapshot as { technicalAudit?: TechnicalSiteAudit } | null)
        ?.technicalAudit
      if (audit?.version !== "technical-site-v1")
        throw new Error("Нет технического аудита с доказательствами.")
      if (
        input.expectedMetric !== "technicalRecheck" &&
        !auth.job.selectedPlatforms.includes(input.platform as never)
      )
        throw new Error("Выберите платформу исходного аудита.")
      next = createTask(journal, input, audit, auth.actor)
      next.tasks[next.tasks.length - 1].baselineFingerprint = implementationBaselineFingerprint(auth.job)
    } else if (input.operation === "update" || input.operation === "recheck") {
      if (input.operation === "update") next = updateTask(journal, input, auth.actor)
      const task = next.tasks.find((t) => t.id === input.taskId)
      if (
        input.operation === "recheck" &&
        (!task?.content || task.status !== "implemented" || journal.events.length >= 1000)
      )
        throw Error("Проверка недоступна.")
      if (task?.content && task.status === "implemented") {
        const { before, phrase, check } = task.content
        const after = await inspectLanding(task.url, auth.job.websiteUrl, phrase)
        const summary = compare(before, after, check)
        task.content = { before, phrase, check, after, summary }
        if (input.operation === "recheck")
          next = {
            ...next,
            revision: journal.revision + 1,
            events: [
              ...next.events,
              {
                id: randomUUID(),
                actor: auth.actor,
                at: after.at,
                kind: "content",
                note: summary,
                taskId: task.id,
              },
            ],
          }
        else next.events[next.events.length - 1].note += " · " + summary
      }
    } else {
      if (journal.events.length >= 1000) throw new Error("Journal capacity reached")
      const task = journal.tasks.find((t) => t.id === input.taskId)
      if (!task) throw new Error("Task not found")
      if (task.source) throw Error("Результат доступен в кабинете в разделе Поиск и внедрения.")
      const follow = await prisma.auditJob.findUniqueOrThrow({
        where: { id: input.followUpId },
        include: {
          report: true,
          queryResults: { select: { query: true, response: true, platform: true, createdAt: true } },
        },
      })
      const verification = assessImplementation(task, auth.job, follow)
      next = {
        ...journal,
        revision: journal.revision + 1,
        tasks: journal.tasks.map((t) => (t.id === task.id ? { ...t, verification } : t)),
        events: [
          ...journal.events,
          {
            id: randomUUID(),
            taskId: task.id,
            at: new Date().toISOString(),
            actor: auth.actor,
            kind: "verified",
            note: JSON.stringify(verification),
          },
        ],
      }
    }
    let saved: number
    if (journal.revision === 0) {
      try {
        await prisma.implementationJournal.create({
          data: { jobId: auth.job.id, data: JSON.parse(JSON.stringify(next)) },
        })
        saved = 1
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") saved = 0
        else throw error
      }
    } else
      saved =
        await prisma.$executeRaw`UPDATE "ImplementationJournal" SET "data"=${JSON.stringify(next)}::jsonb,"updatedAt"=CURRENT_TIMESTAMP WHERE "jobId"=${auth.job.id} AND ("data"->>'revision')::integer=${journal.revision}`
    if (!saved) return NextResponse.json({ error: "Журнал изменился. Обновите страницу." }, { status: 409 })
    return NextResponse.json(next, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Prisma.PrismaClientKnownRequestError
            ? "Не удалось сохранить журнал."
            : error instanceof Error
              ? error.message
              : "Не удалось изменить журнал.",
      },
      { status: 400 },
    )
  }
}
