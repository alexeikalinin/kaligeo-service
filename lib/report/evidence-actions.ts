import type { BriefSection } from "./decision-brief"
import type { QuestionCard } from "../questions/question-cards"
import type { RepeatPanel } from "../analysis/paid-series"
import type { TechnicalSiteAudit } from "../analysis/technical-site-audit"
import type { Editorial } from "./editorial"
const fragments = (s: string) => [
  ...new Set(
    s.match(
      /(?:\+?375|\+7)[\d ()-]{9,18}\d|[0-9][0-9 .,]{0,10}\s*(?:BYN|руб\.?|₽|бел\. р\.)|(?:ул\.|улица |проспект |пр-т )\s*[А-Яа-яЁё -]{3,42},?\s*\d+[а-я]?/gi,
    ) ?? [],
  ),
]
const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]/gu, "")
export function evidenceActions(
  snapshot: unknown,
  site: string,
  cards: QuestionCard[],
  answers: { query: string; response: string; platform: string }[],
  e?: Editorial,
) {
  const s = snapshot as {
    sourceComparisons?: import("../analysis/cited-comparison").Comparison[]
    analysisStages?: { repeats?: { value?: RepeatPanel } }
    sourceDocuments?: { url: string; text: string }[]
    technicalAudit?: TechnicalSiteAudit
  }
  const p = s.analysisStages?.repeats?.value
  const out: BriefSection[] = []
  if (!p || !site) return out
  const host = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, "")
    } catch {
      return ""
    }
  }
  const docs = (s.sourceDocuments ?? []).filter(
    (d) => host(d.url) && host(d.url) === host(site) && typeof d.text === "string",
  )
  const direct = new Set(
    cards
      .filter((c) => c.decision === "accept" && c.mentionRule.metric === "recognition")
      .map((c) => c.query),
  )
  const details = answers
    .filter((r) => direct.has(r.query))
    .flatMap((r) =>
      fragments(r.response).map((value) => {
        const doc = docs.find((d) => normalize(d.text).includes(normalize(value)))
        return (
          r.platform +
          " · «" +
          value +
          "» · " +
          (doc
            ? "совпадает с фрагментом " + doc.url
            : "сверьте с компанией, подтверждение в выборке не найдено")
        )
      }),
    )
  if (details.length)
    out.push({
      id: "claim-check",
      title: "Какие сведения стоит перепроверить",
      lines: [
        "Из прямых ответов выделены цены, адреса и телефоны. Совпадение текста не подтверждает актуальность или принадлежность данных. До публикации сверьте их с карточкой конкретного товара или филиала.",
        ...new Set(details),
      ].slice(0, 7),
    })
  const audit = s.technicalAudit
  if (audit?.pages) {
    const problems = audit.pages.flatMap((page) =>
      page.findings.filter((f) => f.status === "fail").map((f) => ({ url: page.url, ...f })),
    )
    const codes = [...new Set(problems.map((v) => v.id))]
    const ok = audit.pages.filter((x) => x.httpStatus === 200).length
    out.push({
      id: "crawl-summary",
      title: "Что проверить разработчику",
      lines: [
        "Обнаружено адресов — " +
          audit.discovered +
          ". Получили HTTP 200 по " +
          ok +
          " из " +
          audit.selected +
          " выбранных. Остальные адреса не считаем проверенными.",
        ...codes.slice(0, 4).map((id) => {
          const list = problems.filter((v) => v.id === id)
          return list.length + " стр. · " + list[0].action + " Пример — " + list[0].url
        }),
        ...(!codes.length
          ? [
              "Подтверждённых ошибок по этим проверкам нет. Проверьте индексирование важных страниц в поисковых кабинетах.",
            ]
          : []),
      ],
    })
  }
  const verified = s.sourceComparisons ?? []
  for (const [i, item] of verified.slice(0, 5).entries()) {
    out.push({
      id: "cited-proof-" + i,
      title: "Что есть на странице из ответа",
      lines: [
        item.query,
        item.url,
        "Фрагмент страницы · «" + item.quote + "»",
        item.criterion + " · " + item.action,
        "Цитата подтверждает содержание страницы. Причину выбора источника модель не раскрывает.",
      ],
    })
  }
  const external = p.sources.filter(
    (x) => host(x.url) && host(x.url) !== host(site) && !host(x.url).endsWith("." + host(site)),
  )
  if (external.length && e?.plan?.days === 90) {
    const items = [
      ...new Map(
        external
          .slice()
          .reverse()
          .map((x) => [host(x.url), x]),
      ).values(),
    ]
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
    out.push({
      id: "media-actions",
      title: "План работы с внешними площадками",
      lines: [
        "Первые 30 дней · изучите источники из ответов. Уточните, принимает ли площадка материалы и подходит ли её аудитория. Каталогу предложите сведения о компании, редакции — проверяемый пример.",
        ...items.map(
          (x, i) =>
            x.url +
            " · ссылок в ответах — " +
            x.count +
            ". Тема для проверки — «" +
            (x.query ?? e.topics?.[i] ?? e.focus?.query ?? p.cells[0]?.query) +
            "».",
        ),
        "Дни 31–60 · отправьте выбранной площадке исходные данные, ограничения и пример. Отметьте в журнале адрес опубликованного материала.",
        "Дни 61–90 · повторите вопросы и проверьте, где появилась ссылка на новый материал. Отдельно отметьте, назвали ли компанию.",
      ],
    })
  }
  return out
}
