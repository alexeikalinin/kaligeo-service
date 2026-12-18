import { getBaseTier } from "@/lib/gates"
import {createPublicDraft} from "@/lib/audit-intake"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { marketFromHost } from "@/lib/market"
import { z } from "zod"
import { Redis } from "@upstash/redis"
import { notifyNewAuditRequest } from "@/lib/notify"
import { getCorsHeaders, corsOptionsResponse } from "@/lib/cors"

/** Detect market ("ru" | "by") from request origin — determines Alfa-Bank merchant used at payment time */
function detectMarket(origin: string | null): "ru" | "by" {
  if (origin?.includes("kaligeo.by")) return "by"
  return "ru" // default to RU
}

const PLATFORMS = ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY", "DEEPSEEK", "YANDEXGPT", "GIGACHAT", "ALISA", "GROK"] as const

const SubmitSchema = z.object({
  commercialPriorities:z.array(z.object({topic:z.string().trim().min(1).max(70),importance:z.number().int().min(1).max(5),margin:z.number().int().min(1).max(5).optional()})).max(3).optional(),
  clientEmail: z.string().email(),
  websiteUrl: z.string().url(),
  companyName: z.string().min(1).max(100),
  niche: z.string().max(200).default(""),
  competitors: z.array(z.string()).max(10).default([]),
  tier: z.enum(["BASIC", "STANDARD", "ADVANCED", "MONITOR_START", "MONITOR_PRO", "MONITOR_AGENT"]).default("BASIC"),
  selectedPlatforms: z.array(z.enum(PLATFORMS)).optional(),
  baselineJobId: z.string().optional(),
  followUpScheduledAt: z.string().datetime().optional(),
  source: z.string().max(64).refine(value => !["qa-acceptance","renewal","renewal-pending"].includes(value), "Reserved source").optional(),
})

const RATE_LIMIT = 3
const WINDOW_SECONDS = 3600

async function checkRateLimit(ip: string): Promise<boolean> {
  if (!process.env.UPSTASH_REDIS_REST_URL) return true

  try {
    const redis = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN ?? "",
    })
    const key = `rl:audit:${ip}`
    const count = await redis.incr(key)
    if (count === 1) await redis.expire(key, WINDOW_SECONDS)
    return count <= RATE_LIMIT
  } catch {
    return true
  }
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req.headers.get("origin"))
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown"
  const allowed = await checkRateLimit(ip)

  const corsHeaders = getCorsHeaders(req.headers.get("origin"))

  if (!allowed) {
    return NextResponse.json(
      { error: "Слишком много запросов. Попробуйте через час." },
      { status: 429, headers: corsHeaders }
    )
  }

  try {
    const body = await req.json()
    const data = SubmitSchema.parse(body)
    await prisma.serviceInquiry.create({ data: { kind: "audit", payload: JSON.parse(JSON.stringify(data)) } })

    const email = data.clientEmail.toLowerCase().trim()

    const market = req.headers.get("origin") ? detectMarket(req.headers.get("origin")) : marketFromHost(req.headers.get("host"))

    // A single deployment can reserve one unique primary key for a BY smoke test.
    // The test recipient and ID come from the server. Never accept a client-selected ID.
    const reserved = !!process.env.BY_TEST_RECIPIENT && email === process.env.BY_TEST_RECIPIENT
    if (reserved && (!process.env.BY_TEST_JOB_ID || market !== "by" ||
        req.headers.get("origin") !== "https://kaligeo.by" || data.source !== "landing-by" ||
        data.tier !== "BASIC" || !["https://gamepark.by","https://gamepark.by/"].includes(data.websiteUrl??"") ||
        data.companyName !== "GamePark" || !(Date.now() < Date.parse(process.env.BY_TEST_UNTIL ?? "")))) {
      return NextResponse.json({ error: "Тестовая заявка недоступна" }, { status: 403, headers: corsHeaders })
    }

    // Create the client without replacing profile data on later public orders.
    const client = await prisma.client.upsert({
      where: { email },
      update: {}, // An unauthenticated order must never overwrite account settings.
      create: { email, companyName: data.companyName, websiteUrl: data.websiteUrl },
    })

    if (data.baselineJobId) {
      const baseline = await prisma.auditJob.findFirst({ where: { id: data.baselineJobId, clientId: client.id, market, websiteUrl: data.websiteUrl }, select: { tier: true } })
      if (!baseline) return NextResponse.json({ error: "Предыдущий аудит этого сайта не найден" }, { status: 400, headers: corsHeaders })
      if (getBaseTier(baseline.tier) !== getBaseTier(data.tier)) {
        return NextResponse.json({ error: "Для сравнения нужен аудит того же уровня. Чтобы сменить тариф, оформите отдельный аудит без сравнения." }, { status: 400, headers: corsHeaders })
      }
    }

    // Если у клиента есть BrandProfile для этого домена — берём конкурентов и нишу из него
    const brandProfile = await prisma.brandProfile.findFirst({
      where: { clientId: client.id, websiteUrl: { contains: new URL(data.websiteUrl).hostname } },
      orderBy: { updatedAt: "desc" },
    })

    const effectiveCompetitors = brandProfile?.competitors.length
      ? brandProfile.competitors
      : data.competitors
    const effectiveNiche = brandProfile?.niche || data.niche

    const job = await createPublicDraft({
        ...(reserved ? { id: process.env.BY_TEST_JOB_ID } : {}),
        clientEmail: email,
        clientId: client.id,
        websiteUrl: data.websiteUrl,
        companyName: data.companyName,
        niche: effectiveNiche,
        ...(data.commercialPriorities?.length && ["ADVANCED","MONITOR_AGENT"].includes(data.tier)
          ? {analysisSnapshot:{commercialPriorities:data.commercialPriorities}} : {}),
        competitors: effectiveCompetitors,
        tier: data.tier, // Price is calculated server-side from this validated tier.
        status: "PENDING_PAYMENT",
        market,
        ...(data.selectedPlatforms?.length ? { selectedPlatforms: data.selectedPlatforms } : {}),
        ...(data.baselineJobId ? { baselineJobId: data.baselineJobId } : {}),
        ...(data.followUpScheduledAt ? { followUpScheduledAt: new Date(data.followUpScheduledAt) } : {}),
        ...(data.source ? { source: data.source } : {}),
        ...(brandProfile ? { brandProfileId: brandProfile.id } : {}),
    })
    if (!job) return NextResponse.json({error:"Заявка на этот сайт и тариф уже принята. Проверьте почту или обратитесь в поддержку."},{status:409,headers:corsHeaders})

    // Fire-and-forget — не блокируем ответ клиенту
    notifyNewAuditRequest({
      createdAt: job.createdAt,
      companyName: data.companyName,
      clientEmail: email,
      websiteUrl: data.websiteUrl,
      tier: data.tier,
      clientNumber: client.clientNumber,
      market,
      jobId: job.id,
    }).catch(console.error)

    return NextResponse.json(
      {
        success: true,
        jobId: job.id,
        message: "Заявка принята. После подтверждения оплаты мы запустим аудит и отправим отчёт на ваш email в течение 48 часов.",
      },
      { headers: corsHeaders }
    )
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400, headers: corsHeaders })
    }
    console.error("Audit submit error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500, headers: corsHeaders })
  }
}
