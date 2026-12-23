import type { CitationMetrics } from "../analysis/citation-metrics"
import { literalMention } from "../analysis/entity-visibility"
import { namedCompetitors } from "../analysis/competitor-names"
import { answerExcerpt } from "./answer-excerpt"
import { PLATFORM_NAMES } from "./platform-labels"
import type { DecisionBrief } from "./decision-brief"
import type { GeoReportPayload } from "./geo-payload-types"
import { itemsOf, type Editorial } from "./editorial"

type Answer = { query: string; platform: string; response: string }
type Group = { card: { query: string }; answers: Answer[]; hits: Answer[] }

export function readerSummary(
  company: string,
  names: string[],
  groups: Group[],
  p: GeoReportPayload,
  editorial?: Editorial,
  month?: DecisionBrief["month"],
  sections: DecisionBrief["sections"] = [],
) {
  const d = p.discovery.mention,
    r = p.recognition.mention,
    m = month?.total
  const safe = namedCompetitors(names).filter(
    (n) => /^[\p{L}\d][\p{L}\d .&+-]{2,56}$/u.test(n) && literalMention(n, company) < 0,
  )
  const candidates = Array.from(
    new Map(safe.sort((a, b) => a.length - b.length).map((n) => [n.toLowerCase(), n])).values(),
  )
    .filter((n, i, a) => !a.slice(0, i).some((other) => literalMention(n, other) >= 0))
    .slice(0, 30)
  // This is a question-level count, not a rank or an approved competitor panel.
  const examples = groups
    .map((g) => {
      const others = candidates
        .filter((n) => literalMention(g.card.query, n) < 0)
        .map((name) => ({ name, matches: g.answers.filter((a) => literalMention(a.response, name) >= 0) }))
        .filter((o) => o.matches.length)
        .sort((a, b) => b.matches.length - a.matches.length)
      const score = (others[0]?.matches.length ?? 0) - g.hits.length
      return { g, others, score }
    })
    .filter((s) => s.others.length)
    .sort((a, b) => b.score - a.score || b.others.length - a.others.length)
  // Same denominator for every bar. Exclude a candidate if any question names it.
  const answers = groups.flatMap((g) => g.answers)
  const peers =
    answers.length === d.denominator
      ? candidates
          .filter((n) => groups.every((g) => literalMention(g.card.query, n) < 0))
          .map((name) => ({
            name,
            hits: answers.filter((a) => literalMention(a.response, name) >= 0).length,
          }))
          .filter((row) => row.hits > 0)
          .sort((a, b) => b.hits - a.hits)
          .slice(0, 4)
      : []
  const overviewRows = peers.length ? [{ name: company, hits: d.numerator }, ...peers] : []
  const chartNote =
    "Показаны ваш бренд и до четырёх частых названий из списка сравнения. Один ответ может содержать несколько названий. Упоминание не означает рекомендацию."
  const chartAction = peers.length
    ? "Начните с «" +
      peers[0].name +
      "». Найдите вопрос, где встречается это название. Сверьте, какой критерий выбора назван в ответе и подтверждён ли он на вашем сайте."
    : ""
  const best = examples[0]
  const sample = best?.others[0].matches.find((a) => !best.g.hits.includes(a)) ?? best?.others[0].matches[0]
  const example =
    sample && best
      ? {
          query: best.g.card.query,
          total: best.g.answers.length,
          values: [
            { name: company, hits: best.g.hits.length },
            ...best.others.slice(0, 4).map((o) => ({ name: o.name, hits: o.matches.length })),
          ],
          source: PLATFORM_NAMES[sample.platform] ?? sample.platform,
          excerpt: answerExcerpt(sample.response, best.others[0].name),
        }
      : undefined
  const first = editorial?.draft?.comparison
  const external = editorial?.publications?.items.find((i) =>
    sections.some((section) => section.id.startsWith("publication-") && section.lines.includes(i.url)),
  )
  const domain = sections.find((section) => section.id === "identity")?.lines[0]?.split(". Здесь")[0]
  const drafts = editorial
    ? itemsOf(editorial).flatMap(({ draft }) =>
        draft
          ? [
              {
                title: draft.heading,
                url: draft.url,
                copy: draft.copy,
                faq: draft.faq,
                placement: draft.placement,
              },
            ]
          : [],
      )
    : []
  const headline =
    !d.denominator && !m
      ? "Для оценки упоминаний не хватает ответов"
      : m
        ? m.after === m.before
          ? m.gains
            ? "Общая доля та же, но ответы изменились"
            : "Частота упоминаний не изменилась"
          : m.after > m.before
            ? "Ваш бренд стали называть чаще"
            : "Ваш бренд стали называть реже"
        : !d.numerator
          ? "Без подсказки бренд не назвали"
          : d.numerator === d.denominator
            ? "Бренд назвали в каждом ответе"
            : "Как часто покупатель встречает ваш бренд"
  const takeaway = m
    ? "Сравнили " +
      m.total +
      " пар ответов на одинаковые вопросы. Новых упоминаний — " +
      m.gains +
      ", потерянных — " +
      m.losses +
      ". " +
      (!m.gains && !m.losses
        ? "Проверьте, опубликованы ли прошлые правки и доступны ли они поиску."
        : "Сначала проверьте, в каких ответах изменился состав названных компаний.")
    : !d.denominator
      ? "Системы не вернули пригодных ответов. Повторите замер перед выводами о видимости."
      : d.numerator
        ? "Название встретилось в " +
          d.numerator +
          " из " +
          d.denominator +
          " ответов. Упоминание может быть нейтральным. Чтобы оценить рекомендацию, прочитайте сам ответ."
        : "Мы задали системам вопросы покупателей без названия компании. В полученных ответах бренд не встретился. Результат относится только к этим вопросам."
  const direct = r.denominator
    ? "Когда в вопросе уже было название, его повторили в " +
      r.numerator +
      " из " +
      r.denominator +
      " ответов. " +
      (domain ? domain + "." : "Это не подтверждает точность описания компании.")
    : "Прямых вопросов с названием бренда в этой выборке нет."
  const steps = [
    {
      when: "Первая неделя",
      owner: "Редактор",
      title: m && editorial?.check ? "Проверить прошлую правку" : "Уточнить предложение на сайте",
      text:
        m && editorial?.check
          ? editorial.check + " Сверьте адрес и дату публикации в журнале."
          : (first?.action ??
            (editorial?.draft?.placement ||
              "Возьмите вопрос из отчёта. Дайте на странице услуги прямой ответ с условиями, примером и ограничениями.")),
    },
    {
      when: "Вторая неделя",
      owner: "Владелец бизнеса",
      title: external ? "Подготовить данные для обзора" : "Сверить информацию о компании",
      text: external
        ? new URL(external.url).hostname.replace(/^www\./, "") + " · " + external.action
        : "Сравните адрес сайта, название и контакты в прямых ответах с официальной страницей. Исправьте противоречия в карточках компании и сохраните ссылки.",
    },
    {
      when: "Через 30 дней",
      owner: "Аналитик",
      title: "Повторить измерение",
      text:
        (first?.verify ?? "Сверьте опубликованный текст с задачей.") +
        " Повторите те же вопросы в тех же системах. Сравните долю ответов с названием, отдельно проверьте советы и ссылки.",
    },
  ]
  const available =
    (p.evidence.citation as CitationMetrics | null)?.platforms?.filter(
      (c) => c.ownedCitationRate !== null && c.eligible > 0,
    ) ?? []
  const sources = available.reduce(
    (acc, row) => ({ hits: acc.hits + row.ownedAnswers, total: acc.total + row.eligible }),
    { hits: 0, total: 0 },
  )
  const indicators = [
    {
      label: "Без подсказки",
      hits: d.numerator,
      total: d.denominator,
      caption: "Бренд назван в ответе на вопрос без его названия.",
    },
    {
      label: "Прямой вопрос",
      hits: r.numerator,
      total: r.denominator,
      caption: "Вопрос содержал название, и система его повторила.",
    },
    {
      label: "Ссылка на сайт",
      ...sources,
      caption: sources.total
        ? "Только ответы с данными об источниках."
        : "Системы не передали достаточно данных о ссылках.",
    },
  ].map((item) => ({ ...item, value: item.total ? item.hits + " из " + item.total : "Нет данных" }))
  const reading = sources.total
    ? "Ссылки проверены отдельно по данным " +
      available.map((c) => PLATFORM_NAMES[c.platform] ?? c.platform).join(", ") +
      ". Один ответ может содержать и название, и ссылку."
    : "Если система не передала список источников, узнать по нему частоту ссылок нельзя. Это не нулевой результат."
  return {
    overviewRows,
    chartNote,
    chartAction,
    indicators,
    reading,
    drafts,
    headline,
    takeaway,
    direct,
    example,
    steps,
    hits: d.numerator,
    total: d.denominator,
    questions: groups.length,
    platforms: p.platforms.length,
    directHits: r.numerator,
    directTotal: r.denominator,
  }
}
export type ReaderSummary = ReturnType<typeof readerSummary>
