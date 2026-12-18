import type { BriefSection } from "./decision-brief"
export type CitedHeading = {
  url: string
  heading: string
  checked: string
  topics?: string[]
  signals?: string[]
}
export function citedHeading(url: string, html: string, checked: string): CitedHeading | undefined {
  const visible = html.replace(
    /<!--[\s\S]*?-->|<(script|style|template|noscript|nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi,
    " ",
  )
  const clean = (s: string) =>
    s
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;|\s+/g, " ")
      .trim()
  const headings = [
    ...new Set(
      [...visible.matchAll(/<h[123]\b[^>]*>([\s\S]*?)<\/h[123]>/gi)]
        .map((m) => clean(m[1]))
        .filter(
          (t) =>
            t.length >= 6 &&
            t.length <= 100 &&
            !/[<>@]|https?:|captcha|access denied|доступ запрещ|404|ошибка|cloudflare/i.test(t),
        ),
    ),
  ]
  const text = clean(visible)
  const signals = Object.entries({
    цена: /\d\s*(?:BYN|руб|₽|€|USD|EUR)|[€$]\s*\d/i,
    срок: /\d+\s*(?:дн|час|дней|минут|недел|days|hours)/i,
    условия: /условия|требования|ограничения|requirements|terms/i,
    действие: /записаться|оставить заявку|заказать|в корзину|купить|book now|contact us|add to cart/i,
  })
    .filter(([, r]) => r.test(text))
    .map(([k]) => k)
  if (headings.length) return { url, heading: headings[0], checked, topics: headings.slice(0, 20), signals }
}
export function comparison(task: BriefSection, ref: CitedHeading): BriefSection {
  return {
    id: "benchmark",
    title: "Что видит клиент на двух сайтах",
    lines: [
      task.lines[0],
      task.lines[1],
      task.lines[2],
      ref.url,
      "Заголовок на " + new URL(ref.url).hostname + " от " + ref.checked + " — «" + ref.heading + "».",
      "Сравните, можно ли из заголовка и первого абзаца понять условия выбора. Попросите сотрудника найти ответ на исходный вопрос на обеих страницах и запишите, каких сведений ему не хватило.",
      "Это пример из ссылок системы. По ссылке нельзя установить причину выбора сайта или подтвердить обещания продавца.",
    ],
  }
}
