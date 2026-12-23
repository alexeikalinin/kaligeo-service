import { randomUUID } from "node:crypto"
import { z } from "zod"
import type { TechnicalSiteAudit } from "../analysis/technical-site-audit"
export const enabled = () => process.env.IMPLEMENTATION_JOURNAL_ENABLED !== "false"
export const createTaskSchema = z
  .object({
    operation: z.literal("create"),
    revision: z.number().int().min(0),
    url: z.string().url(),
    findingId: z.string().min(1),
    owner: z.string().trim().max(120),
    dueAt: z.string().datetime().nullable(),
    expectedMetric: z.enum(["mentionRate", "ownedCitationRate", "technicalRecheck"]),
    platform: z.string().max(40),
    effort: z.enum(["low", "medium", "high"]),
  })
  .strict()
export const updateTaskSchema = z
  .object({
    operation: z.literal("update"),
    revision: z.number().int().min(0),
    taskId: z.string(),
    status: z.enum(["planned", "in_progress", "implemented"]),
    note: z.string().trim().min(1).max(2000),
  })
  .strict()
export const verifyTaskSchema = z
  .object({
    operation: z.literal("verify"),
    revision: z.number().int().min(0),
    taskId: z.string(),
    followUpId: z.string().min(1),
  })
  .strict()
export const planSchema = z
  .object({
    operation: z.literal("plan"),
    phrase: z.string().trim().min(4).max(160).optional(),
    revision: z.number().int().min(0),
    url: z.string().url().max(2048),
    action: z.string().trim().min(4).max(3200),
    owner: z.string().trim().min(1).max(100),
    title: z.string().trim().min(2).max(600),
    source: z.enum(["google", "yandex", "audit", "manual"]),
    dueAt: z.string().datetime().nullable(),
  })
  .strict()
export const recheckSchema = updateTaskSchema
  .pick({ revision: true, taskId: true })
  .extend({ operation: z.literal("recheck") })
  .strict()
export interface ImplementationTask {
  content?: {
    before: import("../search/content").Reading
    check?: import("../search/content").Check
    phrase?: string
    after?: import("../search/content").Reading
    summary?: string
  }
  source?: "google" | "yandex" | "audit" | "manual"
  baseline?: { start: string; end: string; clicks: number; impressions: number; manual: boolean }

  aiBaseline?: { named?: string[]; signature: string; total: number; hits: number }
  baselineFingerprint?: string
  id: string
  title: string
  url: string
  action: string
  owner: string
  dueAt: string | null
  expectedMetric: "mentionRate" | "ownedCitationRate" | "technicalRecheck"
  platform: string
  effort: string
  status: "planned" | "in_progress" | "implemented"
  implementedAt: string | null
  evidence: { checkedAt: string; findingId: string; quote: string }
  verification?: {
    followUpId: string
    checkedAt: string
    before: number | string | null
    after: number | string | null
    delta: number | null
    conclusion: string
  }
}
export interface ImplementationJournal {
  version: "implementation-journal-v1"
  revision: number
  tasks: ImplementationTask[]
  events: { id: string; taskId: string; at: string; actor: string; kind: string; note: string }[]
}
export function readJournal(raw: unknown): ImplementationJournal {
  if (raw === null || raw === undefined)
    return { version: "implementation-journal-v1", revision: 0, tasks: [], events: [] }
  const j = raw as ImplementationJournal
  if (
    j.version !== "implementation-journal-v1" ||
    !Number.isInteger(j.revision) ||
    !Array.isArray(j.tasks) ||
    !Array.isArray(j.events)
  )
    throw new Error("Unsupported implementation journal")
  return structuredClone(j)
}
export function createTask(
  j: ImplementationJournal,
  input: z.infer<typeof createTaskSchema>,
  audit: TechnicalSiteAudit,
  actor: string,
  now = new Date(),
): ImplementationJournal {
  if (j.tasks.length >= 100 || j.events.length >= 1000) throw new Error("Journal capacity reached")
  const page = audit.pages.find((p) => p.url === input.url),
    finding = page?.findings.find((f) => f.id === input.findingId && f.status === "fail")
  if (!page || !finding) throw new Error("A confirmed failed technical finding is required")
  if (j.tasks.some((t) => t.url === input.url && t.evidence.findingId === input.findingId))
    throw new Error("Task already exists for this finding")
  const id = randomUUID(),
    at = now.toISOString()
  const task: ImplementationTask = {
    id,
    title:
      (
        {
          http: "Проверить HTTP-ответ страницы",
          "index-directives": "Проверить запрет индексирования",
          canonical: "Исправить canonical",
          "json-ld": "Исправить JSON-LD",
        } as Record<string, string>
      )[input.findingId] ?? "Проверить доступность для поискового робота",
    url: input.url,
    action: finding.action,
    owner: input.owner,
    dueAt: input.dueAt,
    expectedMetric: input.expectedMetric,
    platform: input.platform,
    effort: input.effort,
    status: "planned",
    implementedAt: null,
    evidence: { checkedAt: page.checkedAt, findingId: finding.id, quote: finding.evidence },
  }
  return {
    ...j,
    revision: j.revision + 1,
    tasks: [...j.tasks, task],
    events: [
      ...j.events,
      {
        id: randomUUID(),
        taskId: id,
        at,
        actor,
        kind: "created",
        note: "Создано из доказанной технической находки; ожидаемый эффект — гипотеза.",
      },
    ],
  }
}
export function updateTask(
  j: ImplementationJournal,
  input: z.infer<typeof updateTaskSchema>,
  actor: string,
  now = new Date(),
): ImplementationJournal {
  if (j.events.length >= 1000) throw new Error("Journal capacity reached")
  const task = j.tasks.find((t) => t.id === input.taskId)
  if (!task) throw new Error("Task not found")
  if (task.status === input.status) throw new Error("Status unchanged")
  if (input.status === "implemented" && !task.owner.trim())
    throw new Error("Owner required before implementation")
  const at = now.toISOString()
  return {
    ...j,
    revision: j.revision + 1,
    tasks: j.tasks.map((t) =>
      t.id === task.id
        ? {
            ...t,
            status: input.status,
            implementedAt: input.status === "implemented" ? at : null,
            verification: undefined,
            content: t.content ? { ...t.content, after: undefined, summary: undefined } : undefined,
          }
        : t,
    ),
    events: [
      ...j.events,
      { id: randomUUID(), taskId: task.id, at, actor, kind: input.status, note: input.note },
    ],
  }
}

export function planTask(
  j: ImplementationJournal,
  input: z.infer<typeof planSchema>,
  actor: string,
  site: string,
  baseline?: ImplementationTask["baseline"],
  now = new Date(),
): ImplementationJournal {
  const u = new URL(input.url)
  if (
    u.origin !== new URL(site).origin ||
    u.username ||
    u.password ||
    !["https:", "http:"].includes(u.protocol)
  )
    throw Error("Укажите страницу проверяемого сайта.")
  if (j.tasks.length >= 100 || j.events.length >= 1000) throw Error("Журнал заполнен.")
  if (j.tasks.some((t) => t.url === u.href && t.title === input.title && t.source === input.source))
    throw Error("Задача уже в журнале.")
  if ((input.source === "google" || input.source === "yandex") && !baseline)
    throw Error("Обновите данные запроса.")
  const id = randomUUID(),
    at = now.toISOString()
  const task: ImplementationTask = {
    id,
    title: input.title,
    url: u.href,
    action: input.action,
    owner: input.owner,
    dueAt: input.dueAt,
    source: input.source,
    baseline,
    expectedMetric: "mentionRate",
    platform: "",
    effort: "medium",
    status: "planned",
    implementedAt: null,
    evidence: { checkedAt: at, findingId: "client-plan", quote: input.title },
  }
  return {
    ...j,
    revision: j.revision + 1,
    tasks: [...j.tasks, task],
    events: [...j.events, { id: randomUUID(), taskId: id, at, actor, kind: "created", note: input.action }],
  }
}
