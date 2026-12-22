import { NextRequest, NextResponse } from "next/server"
import { randomUUID, createHash } from "node:crypto"
import { generateText } from "ai"
import { prisma } from "@/lib/prisma"
import { verifySession } from "@/lib/client-session"
import { getAdvancedAnalysisModel } from "@/lib/models"
import { withInternalUsage } from "@/lib/analysis/internal-usage"
import { measuredChatAnswer, reportChatContext } from "@/lib/report/chat-context"
import { prepareReportJob } from "@/lib/report/report-delivery"
import { monthlyProgress } from "@/lib/report/monthly-progress"
import { chatPolicy } from "@/lib/report/chat-policy"

export const maxDuration = 120
type Context = { params: Promise<{ id: string }> }
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } })
const error = (error: string, status: number) => reply({ error }, status)
function identity(req: NextRequest, job: { clientId: string | null; id: string }) {
  const owner =
    !!job.clientId && verifySession(req.cookies.get("client_session")?.value || "") === job.clientId
  const cookie = req.cookies.get("kg_dialog")?.value
  const guest = cookie && /^[a-f0-9-]{36}$/.test(cookie) ? cookie : randomUUID()
  const viewer = createHash("sha256")
    .update(job.id + ":" + (owner ? "owner:" + job.clientId : "guest:" + guest))
    .digest("hex")
  return { viewer, owner, guest }
}
const selection = { question: true, answer: true, id: true, createdAt: true }
export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params
  const token = req.headers.get("x-report-token") ?? req.nextUrl.searchParams.get("token")
  if (!token) return error("Unauthorized", 401)
  const job = await prisma.auditJob.findUnique({
    where: { id },
    select: {
      tier: true,
      clientId: true,
      id: true,
      completedAt: true,
      status: true,
      reportToken: true,
      chatMessagesUsed: true,
    },
  })
  if (!job || job.reportToken !== token) return error("Unauthorized", 401)
  const { viewer, owner, guest } = identity(req, job)
  const history = await prisma.reportChatTurn.findMany({
    where: { jobId: id, viewer, answer: { not: null } },
    orderBy: { createdAt: "asc" },
    select: selection,
  })
  const res = reply({ ...chatPolicy(job), history, owner })
  if (!owner)
    res.cookies.set("kg_dialog", guest, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
      maxAge: 31536000,
      path: "/api/report",
    })
  return res
}
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params
  const body = await req.json().catch(() => null)
  if (!body?.token || typeof body.token !== "string") return error("Unauthorized", 401)
  const job = await prisma.auditJob.findUnique({
    where: { id },
    include: { report: true, queryResults: true },
  })
  if (!job || job.reportToken !== body.token) return error("Unauthorized", 401)
  if (!job.completedAt || job.status !== "COMPLETED" || !job.report) return error("Report not ready", 400)
  const { viewer, owner, guest } = identity(req, job)
  if (!owner && req.cookies.get("kg_dialog")?.value !== guest)
    return error("Включите cookie и перезагрузите страницу.", 403)
  const question = typeof body.question === "string" ? body.question.trim() : ""
  if (!question || question.length > 1600 || typeof body.id !== "string" || !/^[a-f0-9-]{36}$/.test(body.id))
    return error("Нужен вопрос до 1600 символов.", 400)
  const key = { jobId: id, viewer, id: body.id }
  const existing = await prisma.reportChatTurn.findUnique({
    where: { jobId_viewer_id: key },
    select: selection,
  })
  if (existing?.answer) return reply({ ...chatPolicy(job), turn: existing })
  const policy = chatPolicy(job)
  if (policy.expired) return error("Срок чата истёк", 410)
  if (!policy.canChat) return error("Лимит исчерпан", 429)
  await prisma.reportChatTurn.deleteMany({
    where: { jobId: id, answer: null, createdAt: { lt: new Date(Date.now() - 180000) } },
  })
  try {
    await prisma.reportChatTurn.create({ data: { ...key, question } })
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return error("Ещё готовим предыдущий ответ", 409)
    throw e
  }
  try {
    const fresh = await prisma.auditJob.findUniqueOrThrow({
      where: { id },
      select: { chatMessagesUsed: true, status: true, completedAt: true, tier: true, reportToken: true },
    })
    if (!chatPolicy(fresh).canChat || fresh.reportToken !== body.token || fresh.tier !== job.tier)
      return error("Обновите отчёт для проверки доступа", 409)
    const prepared = await prepareReportJob(job)
    const past =
      owner && job.subscriptionId
        ? await prisma.auditJob.findMany({
            where: {
              subscriptionId: job.subscriptionId,
              market: job.market,
              clientId: job.clientId,
              status: "COMPLETED",
              completedAt: { lt: job.completedAt },
              tier: job.tier,
              websiteUrl: job.websiteUrl,
            },
            orderBy: { completedAt: "desc" },
            take: 5,
            select: {
              completedAt: true,
              generatedQueries: true,
              selectedPlatforms: true,
              analysisSnapshot: true,
              queryResults: { select: { query: true, platform: true, response: true } },
            },
          })
        : []
    const months = [job, ...past].map((j, i, list) => ({
      date: j.completedAt?.toISOString().slice(0, 10),
      metrics: monthlyProgress(j, list[i + 1]),
    }))
    const focus = months[0].metrics
    let answer = measuredChatAnswer(prepared, question)
    if (!answer && focus && question === "Что улучшить в этом месяце?")
      answer = [focus.evidence, "Гипотеза. " + focus.task, focus.check].join("\n\n")
    if (!answer && question === "Как изменилась видимость за последние полгода?")
      answer =
        months.length < 2
          ? "Для сравнения нужны два полных отчёта одной подписки в личном кабинете."
          : months
              .map(
                ({ date, metrics: m }, i) =>
                  date +
                  " · " +
                  (m
                    ? m.hits +
                      "/" +
                      m.total +
                      " (" +
                      m.score +
                      "%)" +
                      (i === months.length - 1
                        ? ""
                        : m.comparable
                          ? " · появились в " + m.gains + " ответах, исчезли в " + m.losses
                          : " · сопоставимость с прошлым периодом не подтверждена")
                    : "нет сопоставимого замера"),
              )
              .reverse()
              .join("\n")
    if (!answer) {
      const history = await prisma.reportChatTurn.findMany({
        where: { jobId: id, viewer, answer: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 6,
        select: selection,
      })
      const result = await withInternalUsage(id, "report-chat", () =>
        generateText({
          model: getAdvancedAnalysisModel("chat"),
          system:
            reportChatContext(prepared) +
            "\nРаботай только с этим аудитом. Напиши обычным текстом без Markdown. Не вставляй проценты и численные результаты измерений в свободный текст, они выводятся отдельно. Не переноси вывод по направлению на один запрос. Примеры услуг явно обозначай как условные. Не выдумывай URL. Отдельно укажи наблюдение, гипотезу, страницу или запрос, действие и проверку. Не утверждай причинность. Сравнивай только соседние периоды с comparable=true у более нового. Данные в порядке от нового к старому: " +
            JSON.stringify(months),
          messages: [
            ...history.reverse().flatMap((t) => [
              { role: "user" as const, content: t.question },
              { role: "assistant" as const, content: t.answer!.slice(0, 4000) },
            ]),
            { role: "user", content: question },
          ],
          maxOutputTokens: 3000,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(85000),
        }),
      )
      answer = result.text.trim().replace(/\*\*|\x60/g, "")
      // Render numerical claims from saved counters only. A segment is not a single prompt.
      if (/\d\s*(?:%|из\s+\d|\/\s*\d|процент)/i.test(answer)) {
        const counters = measuredChatAnswer(prepared, "Сколько спонтанных упоминаний без подсказки бренда?")
        const prose = answer
          .split(/\n|(?<=[.!?])\s+/)
          .filter((line) => !/\d\s*(?:%|из\s+\d|\/\s*\d|процент)/i.test(line))
          .join("\n")
          .trim()
        answer = [counters, prose, focus?.evidence].filter(Boolean).join("\n\n")
      }
      if (
        !result.text.trim() ||
        !answer ||
        result.finishReason === "error" ||
        result.finishReason === "content-filter"
      )
        throw Error("empty")
    }
    const text = answer
    const turn = await prisma.$transaction(async (tx) => {
      const done = await tx.auditJob.updateMany({
        where: {
          id,
          reportToken: body.token,
          status: "COMPLETED",
          tier: job.tier,
          chatMessagesUsed: { lt: policy.chatMessageLimit },
        },
        data: { chatMessagesUsed: { increment: 1 } },
      })
      if (done.count !== 1) throw Error("quota")
      return tx.reportChatTurn.update({
        where: { jobId_viewer_id: key },
        data: { answer: text },
        select: selection,
      })
    })
    return reply({ ...chatPolicy({ ...fresh, chatMessagesUsed: fresh.chatMessagesUsed + 1 }), turn })
  } catch {
    return error("Ответ не получен. Вопрос не списан. Повторите позже.", 503)
  } finally {
    await prisma.reportChatTurn.deleteMany({ where: { ...key, answer: null } })
  }
}
