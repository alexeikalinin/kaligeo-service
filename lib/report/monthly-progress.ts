import { followUp, observation, actionFor } from "./recommendation-guide"
import { literalMention } from "../analysis/entity-visibility"
import { isBrandQuestion } from "../analysis/query-methodology"
import type { QuestionCard } from "../questions/question-cards"
type Period = {
  completedAt?: Date | null
  analysisSnapshot: unknown
  generatedQueries?: unknown
  selectedPlatforms?: string[]
  queryResults?: { query: string; platform: string; response: string }[]
}
export function panel(j: Period) {
  const s = j.analysisSnapshot as {
    scoreVersion?: string
    entityMeasurementVersion?: string
    questionCards?: QuestionCard[]
    methodologyVersion?: string
    measurementPassport?: { hash?: string }
  } | null
  const queries = j.generatedQueries
  if (
    !s?.entityMeasurementVersion ||
    s.scoreVersion !== "entity-frequency-v1" ||
    !Array.isArray(s.questionCards) ||
    !Array.isArray(queries) ||
    !j.selectedPlatforms?.length
  )
    return null
  const cards = s.questionCards.filter((c) => c.decision === "accept" && queries.includes(c.query))
  if (
    !queries.length ||
    queries.some((q) => cards.filter((c) => c.query === q).length !== 1) ||
    new Set(queries).size !== queries.length
  )
    return null
  const cells = new Map<string, { query: string; hit: boolean; platform: string }>()
  const platforms = [...new Set(j.selectedPlatforms)].sort()
  const questions = cards.filter((c) => c.mentionRule.metric !== "recognition" && !isBrandQuestion(c.query))
  for (const c of questions)
    for (const platform of platforms) {
      const rows = j.queryResults?.filter((r) => r.platform === platform && r.query === c.query)
      if (rows?.length !== 1 || !rows[0].response.trim()) continue
      const key = JSON.stringify([
        s.methodologyVersion,
        s.measurementPassport?.hash,
        s.entityMeasurementVersion,
        c.query,
        c.mentionRule.metric,
        [...c.mentionRule.names].sort(),
        platform,
      ])
      cells.set(key, {
        query: c.query,
        platform,
        hit: c.mentionRule.names.some((n) => literalMention(rows[0].response, n) >= 0),
      })
    }
  return { cells, expected: questions.length * platforms.length }
}
export function monthlyProgress(
  j: Period,
  older?: Period,
  skip: ReadonlySet<string> = new Set(),
  topic = "",
  prefer?: (query:string) => number,
) {
  const now = panel(j),
    past = older && panel(older)
  if (!now?.cells.size) return null
  const groups = new Map<string, { query: string; hits: number; n: number; lost: number; absent: string[]; lostOn: string[]; gainedOn: string[] }>()
  let hits = 0,
    gains = 0,
    losses = 0,
    pairs = 0
  for (const [key, c] of now.cells) {
    const previous = past?.cells.get(key)
    const group = groups.get(c.query) ?? { query: c.query, hits: 0, n: 0, lost: 0, absent: [], lostOn: [], gainedOn: [] }
    group.n++
    if (c.hit) {
      hits++
      group.hits++
    } else group.absent.push(c.platform)
    if (previous) {
      pairs++
      if (previous.hit && !c.hit) {
        losses++
        group.lost++
        group.lostOn.push(c.platform)
      }
      if (!previous.hit && c.hit) {
        gains++
        group.gainedOn.push(c.platform)
      }
    }
    groups.set(c.query, group)
  }
  const comparable = !!past && pairs === now.expected && pairs === past.expected
  const ranked = [...groups.values()].sort(
    (a, b) =>
      (comparable ? b.lost - a.lost : 0) || a.hits / a.n - b.hits / b.n || a.query.localeCompare(b.query),
  )
  // When several questions tie, rotate the priority across reporting months.
  const remaining = ranked.filter((x) => !skip.has(x.query))
  if (!remaining.length) return null
  const words = new Set(
    topic
      .toLowerCase()
      .match(/[\p{L}]{5,}/gu)
      ?.map((w) => w.slice(0, 5)),
  )
  const relevance = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .match(/[\p{L}]{5,}/gu)
        ?.map((w) => w.slice(0, 5))
        .filter((w) => words.has(w)),
    ).size
  if (words.size) remaining.sort((a, b) => relevance(b.query) - relevance(a.query))
  const first = remaining[0]
  const ties = remaining.filter(
    (x) =>
      relevance(x.query) === relevance(first.query) &&
      x.hits * first.n === first.hits * x.n &&
      (!comparable || x.lost === first.lost),
  )
  const month = j.completedAt ? j.completedAt.getUTCFullYear() * 12 + j.completedAt.getUTCMonth() : 0
  // Only break equal relevance, coverage and loss ties. Never hide a decline.
  const best = prefer ? Math.max(...ties.map(x=>prefer(x.query))) : 0
  const pool = prefer ? ties.filter(x=>prefer(x.query)===best) : ties
  const focus = pool[month % pool.length] ?? first
  const repeatedGap = comparable && focus.hits === 0 && focus.lost === 0
  const q = focus.query.toLowerCase()
  const baseAction =
    /(?:^|[^а-яё])цен(?:а|ы|е|у|ой|ам|ах)?(?![а-яё])|сколько стоит|бюджет|недорог|стоимост/.test(q)
      ? "Покажите актуальную цену, состав предложения и пример итогового расчёта с датой."
      : /ремонт|сервисн[а-яё]* центр|слом|полом|разъ[её]м|замен[аеуы] /.test(q)
        ? "На странице ремонта разберите подтверждённый случай по этой неисправности. Укажите модель, диагностику, срок, условия гарантии и специалиста. Если услуга недоступна, уточните границы обслуживания."
        : /(?:^|[^а-яё])достав|самовывоз|забрать/.test(q)
          ? "Уточните зону, сроки и стоимость получения заказа. Покажите пример для конкретного района, время приёма заказа и условия самовывоза."
          : /купить|прода[еёюв]|наличи|магазин/.test(q)
            ? "Проверьте, есть ли отдельная доступная страница категории с актуальным наличием, совместимостью, гарантией и ссылками на товары. Сверьте сведения с карточками товаров."
            : /прошив|прошить|чиповк|настройк|настроить/.test(q)
              ? "На странице услуги перечислите поддерживаемые модели и версии, ограничения, влияние на гарантию и порядок диагностики. Укажите только подтверждённые возможности."
              : /где|рядом|город|минск|адрес/.test(q) && !/сравн|лучш|выбра|рекоменд|альтернатив/.test(q)
                ? "Сверьте адрес, часы и условия обслуживания с карточкой в Яндекс Бизнесе. Исправьте расхождения и добавьте маршрут или зону доставки."
                : /сравн|лучш|выбра|рекоменд|альтернатив/.test(q)
                  ? "Сравните доступные варианты по трём критериям выбора. Добавьте пример с исходными условиями и объясните, кому вариант не подойдёт."
                  : "Опубликуйте прямой ответ и один проверяемый пример из практики с датой, автором и условиями применимости."
  const experiment = /консульти|консультаци/.test(q)
    ? "Опишите, как получить консультацию, кто отвечает, что подготовить и какие вопросы входят в услугу. Приведите пример обращения с решением."
    : /оригинальн|подлинност/.test(q)
      ? "В карточках товара укажите производителя и артикул, способ проверки подлинности и условия гарантии. Подтвердите заявления документами или ссылкой на производителя."
      : /самовывоз|забрать/.test(q)
        ? "Уточните на странице получения заказа адрес, часы выдачи, время подтверждения и условия резерва. Проверьте, указано ли, когда можно забрать товар в тот же день."
        : /подарк|подарочн/.test(q)
          ? "Соберите подборку по интересам и бюджету с актуальными ссылками на товары. Укажите совместимость и условия обмена неподходящего подарка."
          : /для реб[её]нка|для детей/.test(q) && /купить|магазин|выбра/.test(q)
            ? "Добавьте проверяемые возрастные ограничения и критерии выбора для родителей. Для каждого варианта укажите ограничения и ссылку на карточку."
            : /(?:^|[^а-яё])достав/.test(q) && repeatedGap
              ? "Если условия доставки уже проиндексированы, проверьте, легко ли найти их из карточки товара. Укажите пример заказа для конкретного района с полной стоимостью и временем получения."
              : baseAction
  const priorHits =
    comparable && past
      ? [...past.cells.values()].filter((r) => r.query === focus.query && r.hit).length
      : null
  const evidence =
    "«" +
    focus.query +
    "» " + observation(focus.hits, focus.n) +
    (priorHits !== null ? " В прошлом замере — " + priorHits + " из " + focus.n + "." : "") +
    (comparable && focus.lost ? " Перестали упоминать — " + focus.lostOn.join(", ") + "." : "") +
    (comparable && focus.gainedOn.length ? " Начали упоминать — " + focus.gainedOn.join(", ") + "." : "") +
    (!focus.lost || !comparable ? (focus.absent.length ? " Без упоминания — " + focus.absent.join(", ") + "." : "") : "")
  const task =
    now.cells.size < now.expected
      ? "Получено " +
        now.cells.size +
        " из " +
        now.expected +
        " ответов. Сначала повторите пропущенные запросы и проверьте доступ платформ."
      : focus.hits === focus.n
        ? "Проверьте точность предложений и ссылок в ответах. Зафиксируйте ошибки и исправьте первоисточник, если сведения устарели."
        : (repeatedGap
            ? "В двух замерах подряд нет упоминаний по этому вопросу. Если уже меняли страницу, проверьте дату последнего обхода и канонический URL. Если робот видел правку, сопоставьте ответ на странице с формулировкой вопроса. "
            : "Проверьте в Вебмастере, какую страницу видят по этому запросу. Если на ней нет ответа, доработайте её. ") +
          (/пример|образец|мониторинг|ежемесяч/i.test(q) ? actionFor(q) : experiment)
  const check =
    now.cells.size < now.expected
      ? "Сначала восстановите полноту ответов. Не считайте пропуски отсутствием бренда."
      : "После правки проверьте индексацию страницы. " + followUp(focus.hits, focus.n)
  return {
    query: focus.query,
    missed: focus.n - focus.hits,
    dropped: comparable ? focus.lost : 0,
    platforms: focus.n,
    hits,
    total: now.cells.size,
    expected: now.expected,
    score: Math.round((100 * hits) / now.cells.size),
    comparable,
    gains: comparable ? gains : null,
    losses: comparable ? losses : null,
    evidence,
    task,
    check,
  }
}
