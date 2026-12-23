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

// Compare like-for-like answers only after the parent report accepts the period.
export function followUpActions(groups: Panel[], edits: Editorial[], previous?: Answer[]): BriefSection[] {
  const result: BriefSection[] = []
  const seen = new Set<string>()
  for (const edit of edits) {
    const query = edit.focus?.query
    const g = groups.find(x => x.card.query === query)
    if (!query || !g?.answers.length || !edit.draft || seen.has(query)) continue
    seen.add(query)
    const old = previous?.filter(a => a.query === query)
    const total = g.answers.length
    const current = new Set(g.hits.map(a => a.platform))
    const comparable = old && old.length === total && new Set(g.answers.map(a => a.platform)).size === total &&
      g.answers.every(a => a.response.trim() && old.filter(x => x.platform === a.platform && x.response.trim()).length === 1)
    const prior = comparable ? old.filter(a => g.card.mentionRule.names.some(n => literalMention(a.response,n) >= 0)) : undefined
    const lost = prior?.filter(a => !current.has(a.platform)) ?? []
    const gained = prior ? g.hits.filter(a => !prior.some(x => x.platform === a.platform)) : []
    const names = (a: Answer[]) => a.map(x => PLATFORM_NAMES[x.platform] ?? x.platform).join(", ")
    const action = lost.length ? "Сравните старые и новые ответы этих систем. Проверьте, какие условия выбора и ссылки появились у конкурента." :
      gained.length ? "Повторите вопрос в тех же системах. Проверьте, ведут ли ссылки на нужную страницу." :
      current.size ? "Сверьте описание товара или услуги с указанной страницей. Отметьте ошибки и ссылки на чужие сайты." :
      "Проверьте индексацию страницы и вынесите прямой ответ в первый абзац. Добавьте пример с критерием выбора."
    result.push({id:"follow-up-"+result.length,title:prior?"Что изменилось по вопросу":"Как проверить результат правки",lines:[
      "«"+query+"»",edit.draft.url,
      "Упоминания бренда — "+(prior ? prior.length+"/"+total+" → " : "")+current.size+"/"+total+".",
      edit.check ?? "Сохраните дату публикации в журнале. Проверьте текст на странице после обновления.",
      gained.length ? "Начали упоминать — "+names(gained)+"." : "",
      lost.length ? "Перестали упоминать — "+names(lost)+"." : "",
      action, prior ? "Разница между замерами сама по себе не доказывает влияние правки." :
      "Через 30 дней повторите тот же вопрос в тех же моделях. Пропущенные ответы исключите из сравнения обеих дат."
    ].filter(Boolean)})
  }
  return result
}
