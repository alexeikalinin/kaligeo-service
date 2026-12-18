import { createHash } from "node:crypto"
import { panel } from "../report/monthly-progress"
import type { ImplementationTask } from "./journal"
type Job = Omit<Parameters<typeof panel>[0], "queryResults"> & {
  tier: string
  subscriptionId?: string | null
  queryResults?: { query: string; platform: string; response: string; createdAt: Date }[]
}
export function questionBaseline(job: Job, query: string) {
  const p = panel(job)
  if (!p || p.cells.size !== p.expected) return null
  const cells = [...p.cells.entries()].filter(([, r]) => r.query === query)
  if (!cells.length) return null
  const signature = createHash("sha256")
    .update(JSON.stringify([job.subscriptionId, job.tier, [...p.cells.keys()].sort()]))
    .digest("hex")
  return { signature, total: cells.length, hits: cells.filter(([, r]) => r.hit).length }
}
export function outcome(task: ImplementationTask, job: Job) {
  if (!task.implementedAt || !task.aiBaseline) return null
  const times = job.queryResults?.filter((x) => x.query === task.title).map((x) => x.createdAt.getTime())
  if (!times?.length || !times.every((t) => t > Date.parse(task.implementedAt!)))
    return "Ждём ответов на этот вопрос после внедрения."
  const next = questionBaseline(job, task.title)
  const before = task.aiBaseline
  if (next?.signature !== before.signature)
    return "Замеры несопоставимы. Проверьте вопросы, платформы и полноту ответов."
  return `Упоминания по этому вопросу до и после внедрения — ${before.hits}/${before.total} → ${next.hits}/${next.total}. Совпадение по времени не доказывает влияние правки.`
}
