import { NextRequest, NextResponse } from "next/server"
import { robotsAllows, hasValidJsonLd } from "@/lib/analysis/domain-check"
import { checkRateLimit } from "@/lib/rate-limit"

export interface DomainCheckResult {
  id: string
  label: string
  passed: boolean | null
  impact: "high" | "medium" | "low"
  fixHint: string
}

export interface DomainCheckResponse {
  score: number | null
  url: string
  checks: DomainCheckResult[]
}

async function fetchWithTimeout(url: string, timeout = 5000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    return await fetch(url, { signal: controller.signal, headers: { "User-Agent": "KaliGEO-DomainCheck/1.0" } })
  } finally {
    clearTimeout(timer)
  }
}

async function checkRobotsTxt(baseUrl: string): Promise<DomainCheckResult> {
  const label = "robots.txt — доступ Googlebot к главной странице"
  try {
    const res = await fetchWithTimeout(`${baseUrl}/robots.txt`)
    if (res.status === 404 || res.status === 410) return { id: "robots", label, passed: true, impact: "medium", fixHint: "Файл отсутствует: запрет через robots.txt не установлен. Это не подтверждает индексирование." }
    if (!res.ok) throw new Error("Unavailable")
    return { id: "robots", label, passed: robotsAllows(await res.text(), "Googlebot"), impact: "medium", fixHint: "Проверьте правила Googlebot для пути /. Другие роботы и страницы требуют отдельной проверки." }
  } catch {
    return { id: "robots", label, passed: null, impact: "low", fixHint: "Не удалось проверить robots.txt. Повторите проверку; доступ поискового робота не установлен." }
  }
}

async function checkLlmsTxt(baseUrl: string): Promise<DomainCheckResult> {
  let passed: boolean | null = null
  try { const res = await fetchWithTimeout(`${baseUrl}/llms.txt`); passed = res.ok ? !!(await res.text()).trim() : res.status === 404 || res.status === 410 ? false : null } catch { /* unknown */ }
  return { id: "llms", label: "llms.txt — дополнительный информационный файл", passed, impact: "low", fixHint: "Необязательный файл. Его отсутствие не доказывает проблему AI-видимости; наличие не гарантирует цитирование. В балл не входит." }
}

async function checkPage(baseUrl: string): Promise<DomainCheckResult[]> {
  let html: string
  try {
    const res = await fetchWithTimeout(baseUrl)
    if (!res.ok) throw new Error("Unavailable")
    html = await res.text()
  } catch {
    return ["schema", "ssr"].map(id => ({ id, label: id === "schema" ? "JSON-LD в исходном HTML" : "Title и H1 в исходном HTML", passed: null, impact: "low" as const, fixHint: "Страница недоступна для проверки. Содержимое не проверено." }))
  }
  return [
    { id: "schema", label: "Синтаксически корректный JSON-LD с @type", passed: hasValidJsonLd(html), impact: "low", fixHint: "Проверены JSON-синтаксис и наличие @type, но не соответствие Schema.org и содержимому. Разметка после JavaScript не проверена. В балл не входит." },
    { id: "ssr", label: "Title и H1 присутствуют в исходном HTML", passed: /<title[^>]*>[\s\S]*?\S[\s\S]*?<\/title>/i.test(html) && /<h1[^>]*>[\s\S]*?\S[\s\S]*?<\/h1>/i.test(html), impact: "low", fixHint: "Проверены только title и H1. Это не проверка всего основного контента и не доказательство SSR или индексирования." },
  ]
}

function normalizeUrl(raw: string): string {
  let url = raw.trim()
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    url = `https://${url}`
  }
  // Remove trailing slash
  return url.replace(/\/$/, "")
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown"
  const allowed = await checkRateLimit(`rl:domaincheck:${ip}`, 10, 60) // 10/min
  if (!allowed) {
    return NextResponse.json({ error: "Слишком много запросов." }, { status: 429 })
  }

  const body = await req.json().catch(() => ({}))
  const rawUrl = body?.url ?? ""
  if (typeof rawUrl !== "string" || !rawUrl || rawUrl.length > 200) {
    return NextResponse.json({ error: "Укажите URL сайта." }, { status: 400 })
  }

  let baseUrl: string
  try {
    baseUrl = normalizeUrl(rawUrl)
    const parsed = new URL(baseUrl)
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error("Invalid URL")
    baseUrl = parsed.origin
  } catch {
    return NextResponse.json({ error: "Некорректный URL." }, { status: 400 })
  }

  const [robots, llms, page] = await Promise.all([
    checkRobotsTxt(baseUrl), checkLlmsTxt(baseUrl), checkPage(baseUrl),
  ])
  const checks = [robots, llms, ...page]
  // No composite AI-readiness score: these limited checks cannot establish it.
  return NextResponse.json({ score: null, url: baseUrl, checks } satisfies DomainCheckResponse)
}
