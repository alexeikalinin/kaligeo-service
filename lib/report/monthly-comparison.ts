import { actionFor, observation } from "./recommendation-guide"
import { literalMention } from "../analysis/entity-visibility"
import { PLATFORM_NAMES } from "./platform-labels"
import type { BriefSection } from "./decision-brief"

type Row = { platform: string; query: string; response: string }
type Sample = {
  card: { query: string; need: string; mentionRule: { names: readonly string[] } }
  answers: Row[]
}
type Pair = { query: string; platform: string; old: boolean; now: boolean; need: string }
export type Movement = {
  name: string
  before: number
  after: number
  total: number
  gains: number
  losses: number
}
const key = (r: Row) => JSON.stringify([r.platform, r.query])
const named = (r: Row, names: readonly string[]) => names.some((n) => literalMention(r.response, n) >= 0)
export function pairMonthlyAnswers(groups: Sample[], previous: Row[], expected: number) {
  const relevant = new Set(groups.map((g) => g.card.query))
  const oldRows = previous.filter((r) => relevant.has(r.query))
  const old = new Map(oldRows.map((r) => [key(r), r]))
  const seen = new Set<string>()
  if (!expected || old.size !== expected || oldRows.length !== expected) return null
  const pairs: Pair[] = []
  for (const { card, answers } of groups)
    for (const answer of answers) {
      const id = key(answer),
        prior = old.get(id)
      if (
        !prior ||
        seen.has(id) ||
        card.query !== answer.query ||
        !prior.response.trim() ||
        !answer.response.trim()
      )
        return null
      seen.add(id)
      pairs.push({
        query: answer.query,
        platform: answer.platform,
        need: card.need,
        old: named(prior, card.mentionRule.names),
        now: named(answer, card.mentionRule.names),
      })
    }
  return pairs.length === expected ? pairs : null
}
export function movement(pairs: Pair[], name: string): Movement {
  return {
    name,
    total: pairs.length,
    before: pairs.filter((r) => r.old).length,
    after: pairs.filter((r) => r.now).length,
    gains: pairs.filter((r) => !r.old && r.now).length,
    losses: pairs.filter((r) => r.old && !r.now).length,
  }
}
function breakdown(pairs: Pair[], field: "query" | "platform" | "need") {
  return [...new Set(pairs.map((r) => r[field]))].map((name) =>
    movement(
      pairs.filter((r) => r[field] === name),
      name,
    ),
  )
}
export const signed = (n: number) => (n > 0 ? "+" : "") + n
export function monthlyDetails(
  pairs: Pair[],
  tier: string,
  priorTasks: BriefSection[],
  docs: { url: string; text: string }[],
) {
  const total = movement(pairs, "Все ответы")
  const platforms = breakdown(pairs, "platform")
    .map((m) => ({ ...m, name: PLATFORM_NAMES[m.name] ?? m.name }))
    .sort((a, b) => a.after - a.before - (b.after - b.before))
  const shifts = breakdown(pairs, "query")
  const gains = shifts.filter((r) => r.gains).sort((a, b) => b.gains - a.gains)
  const losses = shifts.filter((r) => r.losses).sort((a, b) => b.losses - a.losses)
  const gaps = shifts.filter((r) => !r.before && !r.after)
  const result: BriefSection[] = []
  const line = (m: Movement) =>
    "«" + m.name + "» — " + m.before + "/" + m.total + " → " + m.after + "/" + m.total + "."
  const focus =
    losses[0] ?? gaps[0] ?? gains[0] ?? [...shifts].sort((a, b) => a.after / a.total - b.after / b.total)[0]
  const lead =
    total.after === total.before
      ? total.losses
        ? "Общая доля не изменилась, но состав ответов изменился."
        : "В тех же ответах бренд встречается с прежней частотой."
      : total.after > total.before
        ? "Упоминаний стало больше."
        : "Упоминаний стало меньше."
  result.push({
    id: "balance",
    title: "Что изменилось за период",
    lines: [
      lead +
        " Бренд появился в " +
        total.gains +
        " ответах и исчез в " +
        total.losses +
        ". Итоговое изменение — " +
        signed(total.after - total.before) +
        ".",
      "В обоих замерах бренд назван в " +
        (total.before - total.losses) +
        " ответах. Без упоминания в обоих замерах — " +
        (total.total - total.before - total.gains) +
        ".",
      ...(losses.length ? ["Проверить потерю. " + line(losses[0])] : []),
      ...(gains.length ? ["Наибольший прирост по числу новых упоминаний. " + line(gains[0])] : []),
      ...(gaps.length
        ? [
            "Ни одного упоминания в обоих замерах по " +
              gaps.length +
              " из " +
              shifts.length +
              " вопросов. Пример — «" +
              gaps[0].name +
              "».",
          ]
        : []),
      "Каждая пара — один вопрос в одной системе. Одинаковая частота может скрывать смену ответов. Два замера не доказывают причину изменений.",
    ],
  })
  result.push({
    id: "movement",
    title: "Динамика по системам",
    lines: platforms.map(
      (m) =>
        m.name +
        " — " +
        m.before +
        "/" +
        m.total +
        " → " +
        m.after +
        "/" +
        m.total +
        ". Появилось " +
        m.gains +
        ", исчезло " +
        m.losses +
        ".",
    ),
  })
  if (tier !== "MONITOR_START") {
    const needs = breakdown(pairs, "need").sort((a, b) => a.after - a.before - (b.after - b.before))
    result.push({
      id: "needs-change",
      title: "Какие задачи клиентов затронуты",
      lines: needs
        .slice(0, 6)
        .map(
          (m) =>
            m.name +
            " — " +
            m.before +
            "/" +
            m.total +
            " → " +
            m.after +
            "/" +
            m.total +
            ". Изменение — " +
            signed(m.after - m.before) +
            ".",
        ),
    })
  }
  const checks = priorTasks.flatMap((task) => {
    const q = shifts.find((m) => task.lines[0].startsWith("«" + m.name + "»"))
    if (!q) return []
    const doc = docs.find((d) => d.url === task.lines[1])
    const quote = task.lines[2].match(/«(.+)»/u)?.[1]
    const status =
      !doc || !quote
        ? "Текста для сверки нет."
        : doc.text.includes(quote)
          ? "Исходный фрагмент по-прежнему есть на странице."
          : "Прежний фрагмент не найден. Проверьте новую редакцию вручную."
    return [task.title + ". " + line(q) + " " + status, task.lines[1]]
  })
  if (checks.length)
    result.push({
      id: "recheck",
      title: "Повторная проверка страниц",
      lines: [
        ...checks,
        "Вопросы и исходные фрагменты восстановлены по материалам прошлого замера. Наличие или отсутствие текста не подтверждает выполнение задачи. Сверьте дату публикации и обращения за одинаковые периоды.",
      ],
    })
  if (focus) {
    const targets = pairs
      .filter(
        (r) =>
          r.query === focus.name &&
          (losses.length ? r.old && !r.now : gaps.length ? !r.now : gains.length ? !r.old && r.now : true),
      )
      .map((r) => PLATFORM_NAMES[r.platform] ?? r.platform)
    result.push({
      id: "next-month",
      title: "Решение на следующий месяц",
      lines: [
        (losses.length
          ? "Сначала перепроверьте потерю"
          : gaps.length
            ? "Начните с устойчивого пропуска"
            : gains.length
              ? "Проверьте, сохраняется ли прирост"
              : "Повторите контроль") +
          " по вопросу «" +
          focus.name +
          "».",
        observation(focus.after, focus.total) + " Системы для проверки — " + targets.join(", ") + ".",
        "Что сделать — " + (losses.length
          ? "Сопоставьте прежний и новый ответы и их источники. Если условия устарели, исправьте их на указанной странице."
          : gaps.length
            ? "Проверьте, видел ли робот прошлую правку. Если да, изучите источники вместо повторной публикации. " + actionFor(focus.name)
            : "Проверьте, верно ли описаны услуги и куда ведут ссылки. Сохраните удачный пример и дату."),
        "Как проверить — повторите вопрос в тех же режимах. Ответов с брендом сейчас — " +
          focus.after +
          "/" +
          focus.total +
          ". " +
          (losses.length
            ? "Проверьте, вернулись ли упоминания в перечисленных системах."
            : gaps.length
              ? "Зафиксируйте первое появление бренда и отдельно проверьте, ведёт ли ссылка на ваш сайт."
              : gains.length
                ? "Сверьте, сохранились ли новые упоминания в тех же системах."
                : "При стабильной частоте проверьте точность описания предложения и ссылок."),
        ...(tier === "MONITOR_AGENT"
          ? [
              "Отдельно сравните обращения и конверсию изменённых страниц за равные периоды с похожими страницами без правок. Отметьте акции и изменения наличия. Без этих данных вывод о продажах делать рано.",
            ]
          : []),
      ],
    })
  }
  return { total, platforms, sections: result }
}
