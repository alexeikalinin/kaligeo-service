import type { BriefSection } from "./decision-brief"
import type { CitedHeading } from "./cited-heading"

type Sample = { query: string; need: string; hits: number; total: number; entity: string; audience: string }
export type CommercialInput = { topic: string; importance: number; margin?: number }
const tokens = (line: string) => [
  ...new Set(
    (line.toLowerCase().match(/[\p{L}\d]+/gu) ?? [])
      .filter(
        (t) =>
          t.length >= 3 &&
          !/^(како|каки|где|есть|заказат|можно|купить|найти|компани|подобрат|предлага|выбрать|лучш|кто|или|для|where|with|the$|and$|best$)/i.test(
            t,
          ),
      )
      .map((t) => (/^[а-яё]{6,}$/.test(t) ? t.slice(0, 5) : t)),
  ),
]
function overlap(a: string, b: string) {
  const words = new Set(tokens(b))
  return tokens(a).filter((t) => words.has(t)).length
}
export function rankNeeds(samples: Sample[], inputs: CommercialInput[] = []) {
  const map = new Map<string, Sample[]>()
  for (const s of samples) {
    if (!s.total || s.hits < 0 || s.hits > s.total || !s.need.trim()) continue
    const key = JSON.stringify([s.entity, s.audience, s.need])
    map.set(key, [...(map.get(key) ?? []), s])
  }
  return [...map.values()]
    .map((items) => {
      const hits = items.reduce((n, x) => n + x.hits, 0),
        total = items.reduce((n, x) => n + x.total, 0)
      const need = items[0].need
      const input = inputs.find(
        (x) =>
          tokens(x.topic).length &&
          (overlap(x.topic, need) === tokens(x.topic).length ||
            items.some((s) => overlap(x.topic, s.query) === tokens(x.topic).length)),
      )
      const weight = input ? (input.importance / 3) * (input.margin === undefined ? 1 : input.margin / 3) : 1
      const sample = [...items].sort((a, b) => a.hits / a.total - b.hits / b.total)[0]
      return { need, hits, total, sample, items, input, score: ((total - hits) / total) * weight }
    })
    .filter((g) => g.total > g.hits)
    .sort((a, b) => b.score - a.score)
}
export function bestHeading(ref: CitedHeading, query: string) {
  const choices = (ref.topics ?? [ref.heading]).filter(
    (t) => !/(корзин[еау]!|войти|регистрация|cookie|sign in|thank you)/i.test(t),
  )
  return choices.sort((a, b) => overlap(query, b) - overlap(query, a))[0] ?? ""
}
export function advancedPlan(
  samples: Sample[],
  work: BriefSection[],
  inputs: CommercialInput[],
  refs: CitedHeading[],
  candidates: { url: string; query: string }[],
) {
  const result: BriefSection[] = []
  const ranked = rankNeeds(samples, inputs)
  if (!ranked.length) return result
  const matched = ranked.filter((g) => g.input)
  const lines = ranked
    .slice(0, 4)
    .map(
      (g, i) =>
        i +
        1 +
        ". " +
        g.need +
        " — " +
        (g.total - g.hits) +
        " из " +
        g.total +
        " ответов без упоминания (" +
        Math.round((100 * (g.total - g.hits)) / g.total) +
        "%). " +
        (g.input
          ? "Важность " +
            g.input.importance +
            "/5" +
            (g.input.margin !== undefined ? ", маржинальность " + g.input.margin + "/5" : "") +
            "."
          : "Без коммерческой поправки."),
    )
  result.push({
    id: "economics",
    title: "Приоритеты по направлениям",
    lines: [
      ...lines,
      matched.length
        ? "Порядок по доле пропусков с поправкой на оценки клиента. Каждую оценку делим на 3 и перемножаем коэффициенты. Пропущенная оценка даёт коэффициент 1."
        : "Порядок по доле пропусков в выборке. Данные о спросе и марже не использованы. До начала работ проверьте приоритет по фактическим обращениям и прибыли.",
      ...(inputs.some((x) => !matched.some((g) => g.input === x))
        ? [
            "Часть введённых направлений не совпала с формулировками проверенных потребностей. Для них вес не применялся.",
          ]
        : []),
      "Для небольших выборок проверьте вывод повторным замером. Это не прогноз выручки.",
    ],
  })
  const comparisons: { ref: CitedHeading; query: string; heading: string }[] = []
  const domains = new Set<string>()
  for (const c of candidates) {
    const ref = refs.find((r) => r.url === c.url)
    if (!ref) continue
    const host = new URL(c.url).hostname.replace(/^www\./, "")
    if (domains.has(host)) continue
    const heading = bestHeading(ref, c.query)
    if (!heading || !overlap(c.query, heading)) continue
    comparisons.push({ ref, query: c.query, heading })
    domains.add(host)
    if (comparisons.length === 5) break
  }
  if (comparisons.length)
    result.push({
      id: "peers",
      title: "Как устроены страницы из ответов ИИ",
      lines: [
        ...comparisons.map(
          ({ ref, heading }) =>
            new URL(ref.url).hostname +
            " — «" +
            heading +
            "». " +
            (ref.signals?.length
              ? "В тексте найдены признаки — " + ref.signals.join(", ") + "."
              : "Условия нужно проверить вручную."),
        ),
        "Проверка HTML от " +
          comparisons[0].ref.checked +
          ". Признаки относятся ко всей странице и могут включать другие предложения. Цитируемые сайты могут быть агрегаторами. Это не рейтинг конкурентов.",
      ],
    })
  if (comparisons.length)
    result.push({
      id: "peer-links",
      title: "Как проверить сопоставление",
      lines: comparisons.flatMap((c) => ["«" + c.query + "»", c.ref.url]),
    })
  for (const [i, g] of ranked.slice(0, 3).entries()) {
    const task = work.find((t) => g.items.some((q) => t.lines[0].startsWith("«" + q.query + "»")))
    const q = g.items.find((q) => task?.lines[0].startsWith("«" + q.query + "»")) ?? g.sample
    const related = g.items.find((v) => v.query !== q.query)
    const link = task?.lines[1]
    const heading = task?.title ?? g.need
    const details = /сравн|отлич|выбрать между|compare|versus/i.test(q.query)
      ? "Составьте таблицу вариантов по одинаковым параметрам. Для каждого укажите, в каком случае он подходит, ограничения и дату проверки."
      : /цен|стои|сумм|достав|price|cost|delivery/i.test(q.query)
        ? "Покажите расчёт полной стоимости на одном примере и условия, при которых цена изменится. Сверьте результат с оформлением заказа."
        : "Разделите описание на состав предложения, исключения и порядок обращения. Покажите один пример и объясните, как получить подтверждение условий."
    const ref = comparisons.find((c) => g.items.some((v) => v.query === c.query))
    result.push({
      id: "landing-" + i,
      title: "Страница " + (i + 1) + " · " + g.need,
      lines: [
        "Основной вопрос — «" + q.query + "» Упоминания — " + q.hits + "/" + q.total + ".",
        link
          ? "Начните со страницы " +
            link +
            " Если она решает другую задачу, создайте отдельную страницу и свяжите их ссылками."
          : "Сначала проверьте каталог и поиск сайта. Если подходящей страницы нет, создайте её в разделе соответствующего предложения. Не дублируйте существующий URL.",
        "Заголовок — «" + heading + "». " + details,
        related
          ? "Вопрос для второго блока — «" +
            related.query +
            "» Добавьте подтверждённый ответ и ссылку на условия."
          : "Во втором блоке укажите, что нужно подготовить для обращения и как согласовать условия.",
        ref
          ? "Для сравнения откройте " +
            new URL(ref.ref.url).hostname +
            " и проверьте, легко ли найти раздел «" +
            ref.heading +
            "»."
          : "Проверьте формулировки с сотрудником, который принимает обращения.",
        "Разработчику — обеспечить ответ HTTP 200, доступный текст, корректный canonical и ссылку из раздела. Проверить отправку обращения на мобильном устройстве. Аналитику — сравнить обращения за равные периоды и повторить вопрос через 30 дней.",
      ],
    })
  }
  return result
}
