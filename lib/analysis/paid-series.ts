import { literalMention } from "./entity-visibility"
import type { QuestionCard } from "../questions/question-cards"

export function depth(tier: string) {
  const i = [
    ["BASIC", "MONITOR_START"],
    ["STANDARD", "MONITOR_PRO"],
    ["ADVANCED", "MONITOR_AGENT"],
  ].findIndex((x) => x.includes(tier))
  if (i < 0) throw Error("Unknown paid tier")
  return {
    trials: [2, 3, 5][i],
    search: [2, 4, 6][i],
    crawl: [50, 250, 1000][i],
    pages: [5, 15, 40][i],
    publications: [5, 20, 50][i],
    drafts: [3, 7, 15][i],
    articles: [1, 3, 5][i],
    topics: [5, 15, 30][i],
    peers: [3, 5, 10][i],
    days: [30, 60, 90][i],
  }
}
export type Attempt = {
  platform: string
  query: string
  trial: number
  response: string
  urls?: string[]
  model?: string
}
export function summarize(
  cards: QuestionCard[],
  platforms: string[],
  attempts: Attempt[],
  trials: number,
  search: string,
  limit: number,
) {
  const rows = cards.filter((c) => c.decision === "accept" && c.mentionRule.metric !== "recognition")
  const byKey = new Map(
    attempts.filter((x) => x.response.trim()).map((x) => [JSON.stringify([x.query, x.platform, x.trial]), x]),
  )
  const tally = (card: QuestionCard, platform: string, n: number) => {
    const samples = Array.from({ length: n }, (_, i) =>
      byKey.get(JSON.stringify([card.query, platform, i])),
    ).filter((x) => !!x)
    const models = [...new Set(samples.map((x) => x.model).filter(Boolean))].sort()
    const hits = samples.filter((x) =>
      card.mentionRule.names.some((name) => literalMention(x.response, name) >= 0),
    ).length
    return {
      query: card.query,
      platform,
      hits,
      count: samples.length,
      models,
      complete: samples.length === n && models.length <= 1,
    }
  }
  const cells = rows.flatMap((c) => platforms.map((p) => tally(c, p, trials)))
  const online = rows.slice(0, limit).map((c) => tally(c, search, 1))
  const citations = new Map<string, Set<string>>()
  const contexts = new Map<string, string>()
  for (const x of byKey.values()) {
    if (![search, "PERPLEXITY"].includes(x.platform) || !rows.some((c) => c.query === x.query)) continue
    for (const raw of x.urls ?? [])
      try {
        const u = new URL(raw)
        for (const k of [...u.searchParams.keys()])
          if (/^utm_(source|medium|campaign|content|term)$/i.test(k)) u.searchParams.delete(k)
        if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.href.length > 300)
          continue
        u.hash = ""
        if (!contexts.has(u.href)) contexts.set(u.href, x.query)
        const group = citations.get(u.href) ?? new Set<string>()
        group.add(JSON.stringify([x.platform, x.query, x.trial]))
        citations.set(u.href, group)
      } catch {}
  }
  return {
    trials,
    cells,
    online,
    sources: [...citations]
      .map(([url, s]) => ({ url, count: s.size, query: contexts.get(url) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 50),
  }
}
export type RepeatPanel = ReturnType<typeof summarize>
export function repeatSections(panel?: RepeatPanel, previous?: RepeatPanel) {
  if (!panel?.cells?.length) return []
  const { cells, trials, online, sources } = panel
  const full = cells.filter((x) => x.complete),
    mixed = full.filter((x) => x.hits > 0 && x.hits < trials)
  const always = full.filter((x) => x.hits === trials).length
  const lines = [
    "Каждую пару «вопрос и модель» проверяем " +
      trials +
      " раз. Вопросы с названием бренда исключены. Основной процент отчёта рассчитан по первому проходу.",
    "Полные серии — " +
      full.length +
      " из " +
      cells.length +
      ". Во всех повторах бренд назвали в " +
      always +
      " сериях, иногда — в " +
      mixed.length +
      ", ни разу — в " +
      (full.length - always - mixed.length) +
      ".",
    ...mixed.slice(0, 3).map((x) => x.platform + " · " + x.hits + " из " + trials + " · «" + x.query + "»"),
    mixed.length
      ? "Не делайте вывод о росте по единичному появлению. Повторите эти вопросы при следующем замере."
      : "Результат относится только к проверенным вопросам. Пропуски не считаем отсутствием бренда.",
  ]
  const out = [{ id: "repeat-panel", title: "Как часто ответ меняется", lines }]
  if (previous && previous.trials === trials) {
    const pairs = full.flatMap((c) => {
      const before = previous.cells.find(
        (x) =>
          x.complete &&
          x.query === c.query &&
          x.platform === c.platform &&
          c.models.length === 1 &&
          c.models[0] === x.models[0],
      )
      return before ? [{ ...c, before: before.hits }] : []
    })
    const changes = pairs
      .filter((x) => x.hits !== x.before)
      .sort((a, b) => Math.abs(b.hits - b.before) - Math.abs(a.hits - a.before))
    out.push({
      id: "repeat-change",
      title: "Динамика повторных ответов",
      lines: [
        "Сопоставимых полных серий с той же версией модели — " +
          pairs.length +
          ". Изменилась частота в " +
          changes.length +
          ".",
        ...changes
          .slice(0, 4)
          .map(
            (x) =>
              x.platform + " · было " + x.before + ", стало " + x.hits + " из " + trials + " · " + x.query,
          ),
        "Изменение частоты само по себе не доказывает эффект публикации.",
      ],
    })
  }
  if (online.length)
    out.push({
      id: "online-control",
      title: "Что показывает поиск в интернете",
      lines: [
        "Отдельная проверка через OpenAI Responses с веб-поиском. Модель отличается от GPT-4o, поэтому разницу нельзя объяснить только поиском. Perplexity Sonar в основной выборке тоже использует поиск.",
        ...online.map((x) => {
          const base = cells.find((c) => c.platform === "CHATGPT" && c.query === x.query)
          return (
            "«" +
            x.query +
            "» · с поиском " +
            (!x.count ? "нет данных" : x.hits ? "назвали" : "не назвали") +
            " · GPT-4o без поиска " +
            (base?.count ? base.hits + " из " + base.count : "нет данных")
          )
        }),
      ],
    })
  if (sources.length)
    out.push({
      id: "native-links",
      title: "На какие страницы сослались модели",
      lines: [
        "Число ответов с прямой ссылкой в данных провайдера. Цитирование страницы не означает рекомендации компании.",
        ...sources.slice(0, 6).map((s) => s.count + " × " + s.url),
        "Проверьте, о каких товарах или услугах пишут авторы и какие факты о вашей компании можно подтвердить для их читателей.",
      ],
    })
  return out
}
