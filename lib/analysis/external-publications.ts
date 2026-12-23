import {
  currentAnswerEligibility,
  currentAnswerProvenance,
  type CurrentAnswerRow,
} from "./current-answer-evidence"
import { literalMention } from "./entity-visibility"
import { inspectLanding } from "../search/content"
import type { QuestionCard } from "../questions/question-cards"

export type Panel = { id: string; analysisSnapshot: unknown; queryResults: CurrentAnswerRow[] }
const host = (url: string) => new URL(url).hostname.replace(/^www\./, "")
const normal = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]/gu, "")
export function nativeUrls(job: Panel, row: CurrentAnswerRow) {
  const e = currentAnswerProvenance(job.id, row, job.analysisSnapshot)?.sourceEvidence
  if (
    !e ||
    e.nativeStatus !== "available" ||
    !Array.isArray(e.links) ||
    !currentAnswerEligibility(job.id, row, job.analysisSnapshot).usable
  )
    return []
  return e.links.filter((l) => l?.origin === "provider_citation").map((l) => l.url)
}
function external(raw: string, domains: string[], brands: string[]) {
  try {
    const u = new URL(raw),
      h = host(raw)
    if (
      u.protocol !== "https:" ||
      u.port ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !h.includes(".") ||
      u.pathname === "/" ||
      raw.length > 330 ||
      u.href !== raw
    )
      return false
    return (
      !domains.some((d) => h === d || h.endsWith("." + d) || d.endsWith("." + h)) &&
      !h.split(".").some((part) => brands.includes(normal(part)))
    )
  } catch {
    return false
  }
}
export function targets(job: Panel, site: string, names: string[], client: string, limit=8) {
  const cards = (job.analysisSnapshot as { questionCards?: QuestionCard[] } | null)?.questionCards
  const questions = new Set(
    (Array.isArray(cards) ? cards : [])
      .filter((c) => c.decision === "accept" && c.measurementIntent === "recommendation")
      .map((c) => c.query),
  )
  const brands = [
    ...new Set(
      names
        .map(
          (s) =>
            s
              .trim()
              .replace(/^https?:\/\/(?:www\.)?/i, "")
              .split("/")[0],
        )
        .filter((s) => /^[\p{L}\d][\p{L}\d .&+-]{2,69}$/u.test(s) && normal(s) !== normal(client)),
    ),
  ]
  const excluded = [host(site), ...brands.filter((n) => n.includes(".")).map((x) => x.toLowerCase())]
  const labels = [client, ...brands].map((s) => normal(s.split(".")[0])).filter((n) => n.length >= 3)
  const found: {
    url: string
    name: string
    id: string
    excerpt: string
    query: string
    platform: string
    index: number
  }[] = []
  const frequency = new Map<string, number>()
  for (const row of job.queryResults) {
    if (!questions.has(row.query) || row.platform !== "PERPLEXITY") continue
    const urls = nativeUrls(job, row)
    for (const url of new Set(urls))
      if (external(url, excluded, labels)) frequency.set(url, (frequency.get(url) ?? 0) + 1)
    if (!urls.length) continue
    for (const raw of row.response.split(/\n/)) {
      const line = raw
        .replace(/\*\*/g, "")
        .replace(/^[-• ]+/, "")
        .trim()
      if (
        line.length < 36 ||
        line.length > 360 ||
        /https?:|@|[<>]| или [A-ZА-Я][a-zA-ZА-Яа-я]* (?:AI|Radar|Toolkit)|не (советую|рекомендую|подходит)|нет (данных|информации)/iu.test(line)
      )
        continue
      const hits = brands.filter((n) => literalMention(line, n) >= 0)
      if (hits.length !== 1 || literalMention(row.query, hits[0]) >= 0 || literalMention(line, client) >= 0)
        continue
      const markers = [...line.matchAll(/\[(\d{1,2})\]/g)]
      for (const m of markers) {
        const index = Number(m[1]),
          url = urls[index - 1]
        if (!url || (m.index ?? -1) < literalMention(line, hits[0]) || !external(url, excluded, labels))
          continue
        found.push({
          url,
          name: hits[0],
          id: row.id,
          excerpt: line,
          query: row.query,
          platform: row.platform,
          index,
        })
      }
    }
  }
  const score = (r: (typeof found)[number]) =>
    (frequency.get(r.url) ?? 0) * 2 +
    (/выбор|рекоменд|лучший|подходит|отслежива|показыва/i.test(r.excerpt) ? 4 : 0)
  const seen = new Set<string>()
  return found
    .sort((a, b) => score(b) - score(a) || a.query.localeCompare(b.query))
    .filter((r) => {
      const h = host(r.url)
      if (seen.has(h)) return false
      seen.add(h)
      return true
    })
    .slice(0, Math.min(50,limit))
    .map((r) => ({ ...r, frequency: frequency.get(r.url)! }))
}
export async function readPublication(url: string) {
  let lines: string[] = []
  const read = await inspectLanding(url, new URL(url).origin, "", (_, parts) => {
    lines = parts ?? []
  })
  if (!read.hash) return
  return { lines, at: read.at, hash: read.hash }
}

const themes: [RegExp, string, string][] = [
  [
    /промпт|prompt|собственн.{0,14}вопрос|заданн.{0,14}вопрос/iu,
    "контроль на собственных вопросах",
    "Покажите редактору один вопрос покупателя, два датированных ответа и метод подсчёта. Отдельно укажите, можно ли менять набор вопросов.",
  ],
  [
    /конкурент|competit|сравнени|benchmark/iu,
    "сопоставление с конкурентами",
    "Подготовьте для автора таблицу по одному вопросу. Сопоставьте бренд и альтернативы при одинаковых условиях, приложите дату и исходные ответы.",
  ],
  [
    /тональност|sentiment/iu,
    "контекст упоминания",
    "Дайте редактору по одному нейтральному и оценочному примеру с правилами классификации и ограничениями.",
  ],
  [
    /источник|цитир|citations?|sources?/iu,
    "проверка первоисточника",
    "Опубликуйте разбор одного ответа с активной ссылкой и цитатой из первоисточника. Покажите, какую часть ответа можно перепроверить.",
  ],
  [
    /достав|самовывоз|delivery|pickup/iu,
    "получение заказа",
    "Подготовьте для обзора расчёт доставки с адресом, сроком и итоговой суммой на конкретную дату.",
  ],
  [
    /гаранти|возврат|refund|warranty/iu,
    "условия возврата",
    "Дайте автору ссылку на правила возврата и проверяемый пример с исключениями и сроками.",
  ],
  [
    /тариф|цена|стоимост|бюджет|cost|pricing|price/iu,
    "условия оплаты",
    "Соберите пример расчёта полной стоимости на одном сценарии. Укажите дату, обязательные платежи и ограничения.",
  ],
  [
    /ежеднев|регулярн|daily|weekly|регламент/iu,
    "периодичность проверки",
    "Покажите календарь проверок с датами двух реальных замеров и объясните, как учитываются пропуски.",
  ],
  [
    /интеграц|integrat/iu,
    "совместимость",
    "Предоставьте автору воспроизводимый сценарий подключения с ограничениями и примером результата.",
  ],
]
type Target = ReturnType<typeof targets>[number]
export type Publication = Target & {
  at: string
  hash: string
  quote: string
  topic: string
  action: string
  clientExample?: string
}
export type Findings = { attempted: number; opened: number; items: Publication[] }
export function matchPublication(
  r: Target,
  doc: NonNullable<Awaited<ReturnType<typeof readPublication>>>,
  names: string[],
  client: string,
): Publication | undefined {
  const lines = doc.lines.filter(
    (s) =>
      s.length >= 42 &&
      s.length <= 720 &&
      !/https?:|@|[<>]|не (поддерживает|предлагает|позволяет)|does not|промокод|партнёрская ссылка/iu.test(s),
  )
  const clientExample = lines.find((s) => s.length <= 230 && literalMention(s, client) >= 0)
  for (const [re, topic, action] of themes) {
    if (!re.test(r.excerpt)) continue
    for (const s of lines) {
      const i = literalMention(s, r.name)
      if (i < 0 || i > 68 || names.some((n) => normal(n) !== normal(r.name) && literalMention(s, n) >= 0))
        continue
      const quote = s.length <= 255 ? s : s.slice(0, 249).replace(/\s+\S*$/, "") + "…"
      if (!re.test(quote) || literalMention(quote, r.name) < 0) continue
      return {
        ...r,
        at: doc.at,
        hash: doc.hash,
        quote,
        topic,
        action,
        ...(clientExample ? { clientExample } : {}),
      }
    }
  }
}
export async function research(
  job: Panel,
  site: string,
  names: string[],
  client: string,
  read = readPublication,
  limit=8,
): Promise<Findings> {
  const list = targets(job, site, names, client,limit)
  const result: Findings = { attempted: list.length, opened: 0, items: [] }
  const seen = new Set<string>()
  for (let i = 0; i < list.length; i += 4) {
    const batch = list.slice(i, i + 4)
    const docs = await Promise.all(batch.map((r) => read(r.url).catch(() => undefined)))
    docs.forEach((doc, k) => {
      if (!doc) return
      result.opened++
      const item = matchPublication(batch[k], doc, names, client)
      if (item && !seen.has(doc.hash) && result.items.length < (limit===8?3:limit)) {
        seen.add(doc.hash)
        result.items.push(item)
      }
    })
  }
  return result
}

export function publicationSections(job: Panel, findings: Findings, client: string, previous?: Panel) {
  const sections: { id: string; title: string; lines: string[] }[] = []
  const usedTopics = new Set<string>()
  const answers = job.queryResults
    .filter((r) => r.platform === "PERPLEXITY")
    .map((row) => ({ row, urls: nativeUrls(job, row) }))
    .filter((a) => a.urls.length)
  for (const item of findings.items.slice(0, 3)) {
    const match = answers.find(
      ({ row, urls }) =>
        row.id === item.id &&
        row.query === item.query &&
        urls[item.index - 1] === item.url &&
        row.response.replace(/\*\*/g, "").includes(item.excerpt),
    )
    if (!match || literalMention(item.quote, item.name) < 0 || literalMention(item.excerpt, item.name) < 0)
      continue
    const references = answers.filter((a) => a.urls.includes(item.url))
    const together = references.filter((a) => literalMention(a.row.response, item.name) >= 0)
    const prior = previous?.queryResults.find((r) => r.platform === item.platform && r.query === item.query)
    const last = previous && prior ? nativeUrls(previous, prior) : []
    const same = last.includes(item.url)
    const trend = !previous
      ? ""
      : !last.length
        ? "В прошлом замере нет сопоставимого списка источников по этому вопросу."
        : same
          ? "В обоих замерах по этому вопросу есть эта ссылка. " +
            (literalMention(prior!.response, item.name) >= 0
              ? "Название также встретилось оба раза."
              : "Ранее название не встретилось.")
          : "В прошлом списке по этому вопросу этой ссылки не было."
    const presence =
      literalMention(match.row.response, client) >= 0
        ? "Ваше название также есть в ответе. Сравните контекст и ссылки."
        : "В этом ответе ваше название не найдено."
    const action = usedTopics.has(item.topic)
      ? "Используйте уже подготовленное сравнение. Сверьте критерии второго обзора и предложите автору только недостающие данные со ссылкой на первоисточник."
      : item.action
    usedTopics.add(item.topic)
    sections.push({
      id: "publication-" + sections.length,
      title: host(item.url) + " · " + item.name,
      lines: [
        "«" + item.query + "»",
        "Perplexity API · «" + item.excerpt + "»",
        "Публикация · " +
          item.at.slice(0, 16).replace("T", " ") +
          " UTC" +
          " (дата проверки) · «" +
          item.quote +
          "»",
        item.url,
        "Ссылка №" +
          item.index +
          " в списке этого ответа. Из " +
          answers.length +
          " ответов Perplexity с источниками эту страницу указали в " +
          references.length +
          ", из них в " +
          together.length +
          " встречается и название " +
          item.name +
          ".",
        "Возможный критерий выбора — " + item.topic + ". " + presence,
        item.clientExample
          ? "В публикации также найдено ваше название · «" + item.clientExample + "»"
          : "В просмотренных блоках статьи ваше название не найдено. Проверьте полный текст и другие написания.",
        trend,
        (same ? "Сверьте с журналом, что опубликовано и что изменилось в статье. " : "") + action,
        "Через месяц повторите этот вопрос. Отдельно отметьте название, прямой совет и ссылку на вашу страницу.",
        "Совпадение темы не доказывает причину выбора, достоверность всех условий или независимость публикации.",
      ].filter(Boolean),
    })
  }
  if (previous) {
    const old = (
      previous.analysisSnapshot as {
        analysisStages?: { editorial?: { value?: { publications?: Findings } } }
      } | null
    )?.analysisStages?.editorial?.value?.publications
    const lost: string[] = []
    for (const item of old?.items?.slice(0, 3) ?? []) {
      const prior = previous.queryResults.find(
        (r) => r.id === item.id && r.query === item.query && r.platform === item.platform,
      )
      const now = answers.find((a) => a.row.query === item.query && a.row.platform === item.platform)
      if (
        !prior ||
        !now ||
        nativeUrls(previous, prior)[item.index - 1] !== item.url ||
        now.urls.includes(item.url)
      )
        continue
      lost.push(
        "«" +
          item.query +
          "» · " +
          item.name +
          " · " +
          (literalMention(now.row.response, item.name) >= 0
            ? "название осталось в ответе"
            : "название в новом ответе не найдено"),
        item.url,
      )
    }
    if (lost.length)
      sections.push({
        id: "publication-lost",
        title: "Какие ссылки исчезли из ответа",
        lines: [
          ...lost,
          "Проверяйте изменения в самой статье отдельно. Отсутствие ссылки в новом ответе не означает удаления страницы. Сверьте новые источники по тому же вопросу перед обращением к редактору.",
        ],
      })
  }
  if (!sections.length)
    sections.push({
      id: "publication-limit",
      title: "Внешние публикации",
      lines: [
        "Отобрано ссылок — " +
          findings.attempted +
          ". Прочитано страниц — " +
          findings.opened +
          ". Подтвердить общий критерий в статье и ответе не удалось.",
        "Проверьте источники рядом с названием конкурента в исходном ответе. Если есть обзор, сопоставьте условия и дату. Отсутствие подтверждения не означает, что публикаций нет.",
      ],
    })
  return sections
}
