import { tariffMinor } from "@/lib/billing/prices"
import { isHistoricalTest } from "@/app/admin/(protected)/stats"
import { matchesAdminSession } from "@/lib/admin-auth"
import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { prisma } from "@/lib/prisma"
import { tasks } from "@trigger.dev/sdk/v3"
import { auditPipeline } from "@/trigger/audit-pipeline"
import { z } from "zod"
import { notifyAuditStarted } from "@/lib/notify"

const ConfirmSchema = z.object({
  minor: z.number().int().positive(),
  adminNotes: z.string().optional(),
})

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const cookieStore = await cookies()
  const isAuthed = matchesAdminSession(cookieStore.get("admin_session")?.value)
  if (!process.env.ADMIN_SESSION_TOKEN || !isAuthed)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const parsed = ConfirmSchema.safeParse(body)

  const job = await prisma.auditJob.findUnique({ where: { id } })
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 })

  if (job.source==="qa-acceptance" || id === process.env.BY_TEST_JOB_ID || isHistoricalTest(id))
    return NextResponse.json({ error: "Тестовую оплату подтверждает только банк" }, { status: 409 })
  if (job.paidAt) {
    return NextResponse.json({ error: "Уже подтверждено" }, { status: 400 })
  }

  const expected = job.quotedMinor ?? tariffMinor(job.tier, job.market)
  if (job.tier.startsWith("MONITOR_") || job.subscriptionId)
    return NextResponse.json({ error: "Подписку подтверждает банк" }, { status: 409 })
  if (!parsed.success || !expected || parsed.data.minor !== expected)
    return NextResponse.json({ error: "Сверьте сумму с заказом" }, { status: 400 })
  const { adminNotes } = parsed.data
  const result = await prisma.auditJob.updateMany({
    where: { id, paidAt: null, status: "PENDING_PAYMENT", tier: job.tier, quotedMinor: job.quotedMinor },
    data: {
      paidAt: new Date(),
      status: "PENDING",
      quotedMinor: expected,
      ...(adminNotes ? { adminNotes } : {}),
    },
  })

  if (result.count !== 1)
    return NextResponse.json({ error: "Заявка уже изменилась. Обновите страницу." }, { status: 409 })
  try {
    await tasks.trigger<typeof auditPipeline>(
      "audit-pipeline",
      { jobId: id },
      { idempotencyKey: "manual-payment-" + id },
    )
  } catch {
    await prisma.auditJob.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "FAILED", errorMessage: "Оплата подтверждена. Проверьте очередь перед перезапуском." },
    })
    return NextResponse.json({ error: "Оплата учтена. Проверьте запуск в карточке аудита." }, { status: 503 })
  }

  notifyAuditStarted({
    createdAt: job.createdAt,
    market: job.market as "by" | "ru",
    companyName: job.companyName,
    tier: job.tier,
    jobId: id,
  }).catch(console.error)

  return NextResponse.json({ success: true, message: "Оплата подтверждена, аудит запущен" })
}
