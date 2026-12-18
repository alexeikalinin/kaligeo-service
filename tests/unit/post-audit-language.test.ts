import { beforeEach, expect, it, vi } from "vitest"
const m = vi.hoisted(() => ({ find: vi.fn(), report: vi.fn(), send: vi.fn(), wait: vi.fn() }))
vi.mock("@trigger.dev/sdk/v3", () => ({ task: (v: unknown) => v, wait: { for: m.wait } }))
vi.mock("resend", () => ({ Resend: class { emails = { send: m.send } } }))
vi.mock("@/lib/prisma", () => ({ prisma: { auditJob: { findUnique: m.find }, report: { findUnique: m.report } } }))
import { postAuditSequence } from "@/trigger/post-audit-sequence"

beforeEach(() => {
  vi.clearAllMocks()
  m.find.mockResolvedValue({ id: "qa", companyName: "Retailer", clientEmail: "qa@example.test", niche: "Магазин", websiteUrl: "https://example.test", market: "ru", reportToken: "token", emailOptOut: false })
  m.report.mockResolvedValue({ overallScore: 0, weakPoints: [], competitorMatrix: [], actionPlan: {} })
})

it("does not invent a schema defect or promise an uplift when the report has no findings", async () => {
  await (postAuditSequence as unknown as { run: (v: unknown) => Promise<void> }).run({ jobId: "qa", tier: "BASIC", isTrial: false })
  expect(m.send).toHaveBeenCalledTimes(2)
  const emails = m.send.mock.calls.map(([email]) => email.subject + email.html).join("\n")
  expect(emails).toContain("Недостаточно подтверждённых данных")
  expect(emails).not.toContain("Schema.org")
  expect(emails).not.toContain("+10")
  expect(emails).not.toContain("2–4 недели")
  expect(emails).toContain("рост и срок эффекта не гарантированы") // No legacy generated impact is used in the first-step email.
})

it("does not promote a legacy schema finding into an addressed action without URL evidence", async () => {
  m.report.mockResolvedValue({ overallScore: 0, weakPoints: [{ id: "missing-schema", title: "Проверить разметку", description: "Нужна проверка URL", severity: "high" }], competitorMatrix: [], actionPlan: { quickWins: [{ action: "Проверить страницу", howTo: "Сопоставить факты", impact: "Гарантированный рост +10 через 2–4 недели" }] } })
  await (postAuditSequence as unknown as { run: (v: unknown) => Promise<void> }).run({ jobId: "qa", tier: "BASIC", isTrial: false })
  const emails = m.send.mock.calls.map(([email]) => email.html).join("\n")
  expect(emails).toContain("Адресное действие: N/A")
  expect(emails).not.toContain("Нужна проверка URL")
  expect(emails).not.toContain("Гарантированный рост")
  expect(emails).not.toContain("2–4 недели")
})

it("publishes only scoped saved technical actions in nurture with URL evidence and an explicit hypothesis",async()=>{
 const {geoReportJob}=await import("@/tests/fixtures/geo-report")
 const {inspectTechnicalPage}=await import("@/lib/analysis/technical-page-audit")
 const job=geoReportJob(),checkedAt="2026-11-21T00:00:00.000Z"
 const page=inspectTechnicalPage(job.websiteUrl,{url:job.websiteUrl,status:200,headers:{"content-type":"text/html"},body:'<meta name="robots" content="noindex">',redirects:[]},{status:200,body:"User-agent: *\nAllow: /"},checkedAt)
 m.find.mockResolvedValue({...job,emailOptOut:false,analysisSnapshot:{...job.analysisSnapshot,technicalAudit:{version:"technical-site-v1",checkedAt,selected:1,discovered:1,omitted:0,pages:[page],limitations:[]}}})
 await (postAuditSequence as unknown as {run:(v:unknown)=>Promise<void>}).run({jobId:job.id,tier:"STANDARD",isTrial:false})
 const emails=m.send.mock.calls.map(([email])=>email.html).join("\n")
 expect(emails).toContain("https://brand.test/")
 expect(emails).toContain("Доказательство:")
 expect(emails).toContain("GEO-метрика: native-owned-citation-rate")
 expect(emails).toContain("гипотеза")
 expect(emails).not.toContain("дают результат быстрее всего")
})
