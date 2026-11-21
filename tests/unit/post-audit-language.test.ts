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

it("labels an actual schema finding as a check without a claim about consumer AI", async () => {
  m.report.mockResolvedValue({ overallScore: 0, weakPoints: [{ id: "missing-schema", title: "Проверить разметку", description: "Нужна проверка URL", severity: "high" }], competitorMatrix: [], actionPlan: { quickWins: [{ action: "Проверить страницу", howTo: "Сопоставить факты", impact: "Гарантированный рост +10 через 2–4 недели" }] } })
  await (postAuditSequence as unknown as { run: (v: unknown) => Promise<void> }).run({ jobId: "qa", tier: "BASIC", isTrial: false })
  const emails = m.send.mock.calls.map(([email]) => email.html).join("\n")
  expect(emails).toContain("не гарантирует упоминание или цитирование")
  expect(emails).not.toContain("Гарантированный рост")
  expect(emails).not.toContain("2–4 недели")
})
