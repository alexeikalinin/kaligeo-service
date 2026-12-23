import { PLATFORM_NAMES } from "./platform-labels"
import { literalMention } from "../analysis/entity-visibility"
import type { BriefSection } from "./decision-brief"
import type { Editorial } from "./editorial"

type Answer = { query: string; platform: string; response: string }
type Panel = {
  card: { query: string; mentionRule: { names: readonly string[] } }
  answers: Answer[]
  hits: Answer[]
}
export function implementationTest(
  groups: Panel[],
  work: BriefSection[],
  edits: Editorial[],
  previous?: Answer[],
): BriefSection | undefined {
  const options = groups
    .flatMap((g) => {
      const task = work.find((t) => t.lines[0].startsWith("«" + g.card.query + "»"))
      if (!task || !g.answers.length) return []
      const before = previous?.filter((r) => r.query === g.card.query)
      const comparable =
        before &&
        before.length === g.answers.length &&
        g.answers.every(
          (a) => before.filter((b) => b.platform === a.platform && b.response.trim()).length === 1,
        )
      const named = comparable
        ? before.filter((b) => g.card.mentionRule.names.some((n) => literalMention(b.response, n) >= 0))
        : undefined
      const lost = named?.filter((b) => !g.hits.some((a) => a.platform === b.platform)) ?? []
      return [{ g, task, named, lost }]
    })
    .sort((a, b) => b.lost.length - a.lost.length || work.indexOf(a.task) - work.indexOf(b.task))
  const picked = options[0]
  if (!picked) return
  const { g, task, named, lost } = picked
  const edit = edits.find((e) => e.focus?.query === g.card.query && e.draft?.url === task.lines[1])
  const platforms = (items: Answer[]) => items.map((a) => PLATFORM_NAMES[a.platform] ?? a.platform).join(", ")
  const missed = g.answers.filter((a) => !g.hits.includes(a))
  const total = g.answers.length
  const baseline = g.hits.length + " из " + total
  const measure = named
    ? "Ответов с названием бренда было " + named.length + " из " + total + ", сейчас " + baseline + "."
    : g.hits.length
      ? "Ответов с названием бренда — " + baseline + "."
      : "Ни одна система не назвала бренд. Получено ответов — " + total + "."
  const target = lost.length
    ? "Упоминание исчезло в " + platforms(lost) + ". Сверьте старый и новый ответы в этих системах."
    : missed.length === total
      ? "Для сравнения сохраните исходные ответы и точную формулировку вопроса."
      : missed.length
        ? "Без названия бренда — " + platforms(missed) + "."
        : "Название есть во всех ответах. Сверьте точность условий и адрес сайта."
  const check = edit?.check ? edit.check + " " : ""
  const next = lost.length
    ? "Проверьте, где вернулось упоминание и не исчезло ли оно в других системах."
    : missed.length
      ? "Отметьте, какие системы впервые назвали бренд. Если результат прежний, сначала проверьте, успел ли поисковик заново прочитать страницу."
      : "Отдельно отметьте, в каких ответах появился прямой совет обратиться и ссылка на сайт."
  return {
    id: "implementation-test",
    title: named ? "Как проверить результат за месяц" : "Как проверить первую правку",
    lines: [
      "«" + g.card.query + "»",
      measure + " " + target,
      task.lines[1],
      check + "Зафиксируйте в журнале дату, адрес и фрагмент до и после правки «" + task.title + "».",
      "Через 30 дней повторите вопрос в тех же режимах. " + next,
      "Сравните показы и переходы этой страницы за 28 полных дней до и после публикации. Изменения в поиске и ответах ИИ учитывайте отдельно.",
    ],
  }
}
