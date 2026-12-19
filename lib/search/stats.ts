export type Provider = "google" | "yandex"
export type Row = {
  review?: import("./content").Review
  page?: string
  position?: number
  query: string
  clicks: number
  impressions: number
}
export type Snapshot = {
  start: string
  end: string
  totals?: { clicks: number; impressions: number }
  rows: Row[]
  previous?: { start: string; end: string; rows: Row[] }
  manual?: boolean
}
export function providerOf(value: string): Provider {
  if (value !== "google" && value !== "yandex") throw Error("provider")
  return value
}
export function originOf(value: string) {
  const u = new URL(value)
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password || u.port) throw Error("site")
  return u.origin
}
export function period(now = Date.now(), offset = 0) {
  const day = (n: number) =>
    new Date(now + 3 * 3600000 - (n + 28 * offset) * 86400000).toISOString().slice(0, 10)
  return { start: day(30), end: day(3) }
}
export function row(query: unknown, clicks: unknown, impressions: unknown): Row {
  if (
    typeof query !== "string" ||
    !query.trim() ||
    query.length > 512 ||
    ![clicks, impressions].every((n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0)
  )
    throw Error("invalid metrics")
  return { query: query.trim(), clicks: clicks as number, impressions: impressions as number }
}
export function csvRows(s: string) {
  if (s.length > 2000000) throw Error("size")
  const lines = s.trim().split(/\r?\n/),
    header = lines.shift() || ""
  const sep = header.includes("\t") ? "\t" : header.includes(";") ? ";" : ","
  function fields(line: string) {
    const parts: string[] = []
    let v = "",
      quoted = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (c === '"') {
        if (quoted && line[i + 1] === '"') {
          v += c
          i++
        } else quoted = !quoted
      } else if (c === sep && !quoted) {
        parts.push(v.trim())
        v = ""
      } else v += c
    }
    if (quoted) throw Error("quote")
    return [...parts, v.trim()]
  }
  const h = fields(header).map((x) => x.toLowerCase())
  const q = h.findIndex((x) =>
    /^(top queries|query|queries|запрос|поисковый запрос|популярные запросы|самые популярные запросы|поисковые запросы)$/.test(
      x,
    ),
  )
  const c = h.findIndex((x) => /^(клики|clicks|переходы|число кликов)$/.test(x))
  const i = h.findIndex((x) => /^(показы|impressions|число показов)$/.test(x))
  if (Math.min(q, c, i) < 0 || !lines.length) throw Error("header")
  const num = (a: string) =>
    /^\d+$/.test(a?.replace(/[\s\u00a0]/g, "")) ? Number(a.replace(/\s/g, "")) : NaN
  const rows = lines
    .filter((x) => x.trim())
    .map((x) => {
      const f = fields(x)
      return row(f[q], num(f[c]), num(f[i]))
    })
  if (!rows.length || new Set(rows.map((r) => r.query)).size !== rows.length) throw Error("duplicates")
  return rows.sort((a, b) => b.impressions - a.impressions).slice(0, 100)
}
export function opportunities(s: Snapshot) {
  const prev = s.previous
  const comparable =
    prev &&
    Date.parse(s.start) - Date.parse(prev.end) === 86400000 &&
    Date.parse(s.end) - Date.parse(s.start) === Date.parse(prev.end) - Date.parse(prev.start)
  return s.rows
    .map((r) => {
      const old = comparable ? prev.rows.find((x) => x.query === r.query) : undefined
      const delta = old ? r.clicks - old.clicks : null
      const lost = delta !== null && delta < 0
      const rate = (x: Row) => (x.impressions ? (100 * x.clicks) / x.impressions : null)
      const now = rate(r),
        before = old ? rate(old) : null
      const thin = r.impressions < 30 || (old && old.impressions < 30)
      const visibility =
        old &&
        r.impressions < old.impressions &&
        before !== null &&
        (now === null || (old.impressions - r.impressions) * before >= r.impressions * (before - now))
      const target =
        /(?:^|[^а-яё])(?:цен[аыуеой]?|стоимост[ьи]|сколько стоит|тариф[а-я]*|дешев[а-я]*)(?:$|[^а-яё])/i.test(
          r.query,
        )
          ? "Покажите цену, единицу расчёта и что входит в стоимость. Сверьте сумму в заголовке с условиями на странице."
          : /как |что |почему|зачем|инструкц/i.test(r.query)
            ? "Дайте короткий ответ под заголовком и добавьте проверяемый пример с источником."
            : /сравн|лучш|рейтинг|отзыв/i.test(r.query)
              ? "Добавьте таблицу вариантов с критериями выбора, ограничениями и датой проверки."
              : "Сверьте заголовок и первый абзац с задачей посетителя. Уточните услугу, условия и следующий шаг."
      const positionLoss = old?.position && r.position && r.position - old.position >= 2
      const changed = old?.page && r.page && old.page !== r.page
      const context = changed
        ? "В выборке сменилась ведущая страница. Проверьте обе страницы по запросу, их назначение и внутренние ссылки до правок. "
        : positionLoss
          ? "Средняя позиция ухудшилась. Сравните содержание и доступность страницы с результатами выше по тому же запросу. "
          : ""
      const action = thin
        ? "Мало показов для вывода. В отчёте по запросу зафиксируйте адрес страницы, позицию и страну. Проверьте, совпадает ли язык страницы с аудиторией. " +
          (/[α-ωάέήίόύώ]/i.test(r.query)
            ? "Для запроса на греческом сначала уточните, нужен ли бизнесу этот рынок. "
            : "Если страница не отвечает на запрос, проверьте следующую гипотезу. " + target + " ") +
          "Не меняйте заголовок по единичным кликам. Через 28 дней сравните показы и переходы по этому запросу в той же стране."
        : lost && visibility
          ? "Снижение показов даёт больший или равный вклад в потерю кликов. Найдите страницу по запросу, проверьте её индексацию, позицию и сезонность. Если URL выпал из индекса, проверьте canonical и запреты обхода. Через 28 дней сравните показы и клики по этому URL."
          : lost || !r.clicks || (before !== null && now !== null && now < before)
            ? "В отчёте по запросу откройте страницы. Сначала сравните позиции и устройства. Если позиция стабильна, проверьте сниппет. " +
              target +
              " Через 28 дней сравните CTR и клики по тому же URL при сходной позиции."
            : "Сохраните текущий заголовок. Проверьте, какая страница получает переходы и отвечает ли она на вопрос полностью. " +
              target +
              " Через 28 дней сверьте клики и CTR. Меняйте только один элемент за раз."
      const diff = (n: number) => (n > 0 ? "+" : "") + Number(n.toFixed(1)).toLocaleString("ru-RU")
      const evidence =
        old && before !== null && now !== null
          ? "Показы " +
            diff(r.impressions - old.impressions) +
            ", CTR " +
            diff(now - before) +
            " п. п. При прежнем CTR текущий объём показов дал бы около " +
            Math.round((r.impressions * before) / 100) +
            " кликов. Фактически " +
            r.clicks +
            "."
          : "Нет сопоставимой базы для расчёта изменения CTR."
      const focus = thin
        ? "Накопить данные"
        : lost && visibility
          ? "Проверить видимость страницы"
          : !r.clicks || lost || (now !== null && before !== null && now < before)
            ? "Проверить переходы из выдачи"
            : "Сохранить результат"
      return {
        ...r,
        focus,
        evidence,
        delta,
        old,
        ctr: now === null ? null : Math.round(now * 10) / 10,
        priority: thin ? 0 : lost ? 3 : !r.clicks ? 2 : 1,
        action:
          evidence +
          " " +
          context +
          (r.review?.hash && !/[α-ωάέήίόύώ]/i.test(r.query)
            ? (thin ? "Мало показов для вывода. Сначала подтвердите интерес целевой аудитории. " : "") +
              (lost
                ? visibility
                  ? "В первую очередь проверьте падение показов. "
                  : "Проверьте снижение CTR при сопоставимой позиции. "
                : "") +
              r.review.advice +
              " " +
              (r.position && r.position > 10 && r.position <= 20
                ? "Проверьте, есть ли ссылка из близкого по теме раздела на эту страницу. "
                : "") +
              "После одной правки сравните клики, CTR и позицию по этому запросу и URL за два полных периода по 28 дней в одной стране."
            : action),
      }
    })
    .sort(
      (a, b) => b.priority - a.priority || (a.delta ?? 0) - (b.delta ?? 0) || b.impressions - a.impressions,
    )
}

export function standaloneSite(job: string) {
  if (!job.startsWith("site:")) return null
  try {
    const u = new URL(job.slice(5))
    if (
      u.protocol !== "https:" ||
      job !== "site:" + u.origin ||
      u.port ||
      !/^[a-z0-9.-]+[.][a-z]+$/.test(u.hostname) ||
      u.hostname.length > 253
    )
      return null
    return u.origin
  } catch {
    return null
  }
}
