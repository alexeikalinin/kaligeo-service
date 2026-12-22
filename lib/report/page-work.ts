import type { Editorial } from "./editorial"
import type { BriefSection } from "./decision-brief"

type Document = { url: string; text: string }
type Sample = { query: string; hits: number; total: number; need?: string }
export function pageWork(
  website: string,
  docs: Document[],
  samples: Sample[],
  limit: number,
  edits: Editorial[] = [],
): BriefSection[] {
  const safe = docs.filter((doc) => {
    try {
      const url = new URL(doc.url)
      return (
        typeof doc.text === "string" &&
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        url.origin === new URL(website).origin
      )
    } catch {
      return false
    }
  })
  const weak = samples.filter((s) => s.total && s.hits / s.total < 0.5)
  const result: BriefSection[] = []
  function task(
    q: Sample,
    doc: Document,
    title: string,
    quote: string,
    action: string,
    example: string,
    check: string,
  ) {
    if (result.length >= limit || !doc.text.includes(quote) || result.some((s) => s.lines[1] === doc.url))
      return
    result.push({
      id: "work-" + (result.length + 1),
      title,
      lines: [
        "«" + q.query + "»  " + q.hits + "/" + q.total + " ответов с упоминанием.",
        doc.url,
        "На странице есть фрагмент «" + quote.replace(/[.]+$/, "") + "».",
        action,
        example,
        check,
        "Через 30 дней повторите этот же вопрос в тех же режимах. Исходная частота " +
          q.hits +
          "/" +
          q.total +
          ".",
      ],
    })
  }
  // Reuse a reviewed draft only when both the measured question and its source are still present.
  for (const edit of edits) {
    const draft = edit.draft
    const question = weak.find(q => q.query === edit.focus?.query)
    const doc = safe.find(d => d.url === draft?.url)
    if (!draft?.evidence || !doc || !question || !edit.due || !draft.copy || !draft.heading) continue
    const example = draft.copy.match(/^.{60,240}?[.!?](?=\s|$)/u)?.[0] ?? draft.heading
    task(
      question, doc, draft.heading, draft.evidence,
      "Редактор · до " + edit.due + ". " + draft.gap,
      example + " Полный текст и FAQ — в разделе разбора этой страницы.",
      "Проверьте на странице заголовок «" + draft.heading +
        "» и ответ на вопрос клиента. Сохраните дату и первую фразу опубликованного блока в журнале.",
    )
  }
  if (result.length >= limit) return result
  // Prefer complete, attributable passages. Keep product codes intact across languages.
  const normalize = (text: string): string[] => text.toLowerCase().match(/[\p{L}\d]+/gu) ?? []
  const stems = (text: string) => [
    ...new Set(
      normalize(text)
        .filter(
          (v) =>
            v.length >= 4 &&
            !/^(каки|како|выбра|можно|купить|магазин|помог|найти|предостав|компани|приобрест|доступн|предлага|where|with|best|from)/.test(
              v,
            ),
        )
        .map((v) => (/^[а-яё]{6,}$/.test(v) ? v.slice(0, 5) : v)),
    ),
  ]
  const passages = safe.flatMap((doc) => {
    const bounds =
      doc.text.match(/[^.!?\n]{1,90}от (\d+) (?:рублей|BYN)[^.]{0,40}\. При заказе до \1 [^.]{0,80}\./gi) ??
      []
    const snippets = doc.text.split(/(?<=[.!?])\s+|[\r\n]+/u)
    const prices =
      doc.text.match(
        /(?:^|(?<=\s))[А-ЯЁA-Z][^.!?\n–—]{3,48}?\s*[–—-]\s*\d+(?:[.,]\d+)?\s*(?:BYN|руб|USD|EUR|₽|€)/gu,
      ) ?? []
    return [
      ...new Set([
        ...bounds.map((t) => t.replace(/^.*?(?=Бесплатная доставка)/i, "")),
        ...prices,
        ...snippets,
      ]),
    ]
      .map((t) => t.trim())
      .filter(
        (v) =>
          v.length >= 18 &&
          v.length <= 200 &&
          !/подробнее|обзор|новости|copyright|cookie|@|телефон|меню|войти|регистраци|https?:|<|>|\+\d{3}|\*\*/i.test(
            v,
          ),
      )
      .map((quote) => ({ quote, doc, terms: stems(quote), words: normalize(quote) }))
  })
  const boundsMatch = (quote: string) =>
    quote.match(/от (\d+) (?:рублей|BYN)[^.]{0,40}\. При заказе до \1 [^.]{0,80}\./i)
  const best = weak
    .flatMap((q, index) => {
      const terms = stems(q.query)
      const codes = normalize(q.query).filter(
        (t) => /^[a-z]+\d+|^\d+[a-z]+/.test(t) || (/^[a-z]+$/.test(t) && /[а-яё]/i.test(q.query)),
      )
      return passages.flatMap((p) => {
        if (codes.some((c) => !p.words.includes(c))) return []
        const modifiers = [
          /рассроч/i,
          /кредит/i,
          /достав/i,
          /бесплатн/i,
          /гарант/i,
          /самовывоз/i,
          /онлайн/i,
          /installment/i,
          /warranty/i,
          /delivery/i,
        ]
        if (modifiers.some((m) => m.test(q.query) && !m.test(p.quote))) return []
        if (/по эксплуатации|вопросы по|&nbsp;|проблемы с сайтом/i.test(p.quote)) return []
        const n = terms.filter((t) => p.terms.includes(t)).length
        if (n < 2 || n < Math.ceil(terms.length * 0.35)) return []
        if (
          /гаранти|возврат|компенсац|warranty|refund/i.test(p.quote) &&
          !/гаранти|возврат|компенсац|warranty|refund/i.test(q.query)
        )
          return []
        if (codes.length && terms.filter((t) => !codes.includes(t) && p.terms.includes(t)).length === 0)
          return []
        const price = /\d\s*(?:BYN|руб|USD|EUR|₽|€)/i.test(p.quote)
        return [{ ...p, q, price, quality: n + (price ? 2 : 0) + (boundsMatch(p.quote) ? 4 : 0), index }]
      })
    })
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
  const used = new Set<string>()
  for (const entry of best) {
    if (result.length >= limit) break
    const { q, doc, quote, price } = entry
    if (result.some((t) => t.lines[1] === doc.url)) continue
    if (
      used.has(q.need ?? q.query) &&
      best.some((x) => !used.has(x.q.need ?? x.q.query) && !result.some((t) => t.lines[1] === x.doc.url))
    )
      continue
    used.add(q.need ?? q.query)
    const title =
      price && quote.length < 88 ? quote.split(/\s+[–—-]\s+\d/)[0] : (q.need ?? "Условия предложения")
    const phrase = quote.replace(/[.]+$/, "")
    const threshold =
      /бесплатн\w*.*достав|бесплатная доставка/iu.test(quote) && /составит \d+ рублей/i.test(quote)
        ? boundsMatch(quote)?.[1]
        : undefined
    const action = threshold
      ? "Уточните, какой тариф действует при сумме ровно " +
        threshold +
        ". Согласуйте единое правило на странице и при оформлении."
      : price
        ? "Сверьте стоимость и состав предложения. Разместите их под одним заголовком и укажите, в каких случаях сумма изменится."
        : "Подтвердите условия с ответственным за предложение. Вынесите ключевое условие в начало страницы, рядом добавьте способ обращения."
    const draft = threshold
      ? "Если порог включён и условия подтверждены. «При заказе от " +
        threshold +
        " рублей включительно доставка бесплатна. При меньшей сумме стоимость доставки — " +
        (quote.match(/составит (\d+)/i)?.[1] ?? "по тарифу") +
        " рублей. Проверьте сумму в корзине до оформления заказа»."
      : price
        ? "«" +
          phrase +
          ". Перед оформлением уточните, что входит в эту сумму. Опишите вашу задачу, чтобы мы могли проверить условия и согласовать итоговую стоимость»."
        : "Вопрос для FAQ — «" + q.query + "». Сверьте ответ с фрагментом «" + phrase +
          "». Добавьте конкретное условие и пример. Перед публикацией подтвердите факты."
    task(
      q,
      doc,
      threshold ? "Порог бесплатной доставки" : title,
      quote,
      "Редактор и профильный специалист, первая неделя, 2–4 часа. " + action,
      draft,
      threshold
        ? "Проверьте суммы " +
            [Number(threshold) - 1, Number(threshold), Number(threshold) + 1].join(", ") +
            ". Сумма на странице должна совпадать с корзиной."
        : "На телефоне найдите ответ по заголовку и отправьте тестовое обращение. Проверьте, что сотрудник получил его и видит выбранное предложение.",
    )
  }
  return result
}
