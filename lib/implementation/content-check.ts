import { randomUUID } from "node:crypto"
import type { z } from "zod"
import { inspectLanding, compare, recommend } from "../search/content"
import {
  updateTask,
  type ImplementationTask,
  type ImplementationJournal,
  type updateTaskSchema,
  type recheckSchema,
  type planSchema,
} from "./journal"
export async function baselineContent(
  task: ImplementationTask,
  input: z.infer<typeof planSchema>,
  site: string,
) {
  const before = await inspectLanding(task.url, site, input.phrase)
  task.content = {
    before,
    phrase: input.phrase,
    check: input.phrase
      ? "phrase"
      : input.source === "manual"
        ? undefined
        : recommend(before, task.title).check,
  }
}
export async function reviseContent(
  journal: ImplementationJournal,
  input: z.infer<typeof updateTaskSchema> | z.infer<typeof recheckSchema>,
  actor: string,
  site: string,
) {
  let next = structuredClone(journal)
  if (input.operation === "update") next = updateTask(journal, input, actor)
  const task = next.tasks.find((t) => t.id === input.taskId)
  if (input.operation === "recheck" && (!task?.content || journal.events.length >= 1000))
    throw Error("Проверка недоступна.")
  if (task?.content && (task.status === "implemented" || input.operation === "recheck")) {
    const { before, phrase, check } = task.content
    const after = await inspectLanding(task.url, site, phrase)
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
            actor: actor,
            at: after.at,
            kind: "content",
            note: summary,
            taskId: task.id,
          },
        ],
      }
    else next.events[next.events.length - 1].note += " · " + summary
  }
  return next
}
