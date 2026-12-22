import { load } from "cheerio"
import { createHash } from "node:crypto"
import { fetchPublicPage } from "../analysis/public-page-fetch"
import { robotsAllows } from "../analysis/domain-check"
import { opportunities, type Snapshot } from "./stats"

export type Check = "title" | "h1" | "intro" | "price" | "example" | "comparison" | "phrase"
export type Reading = {
  at: string
  url: string
  unavailable?: string
  hash?: string
  title?: string
  h1?: string
  intro?: string
  found?: Partial<Record<Check, string>>
}
export type Review = {
  check?: Check
  advice: string
  proof: string
  at: string
  change?: string
  hash?: string
}
const trim = (v: string) => v.replace(/\s+/gu, " ").trim()
const norm = (s: string) => trim(s).toLowerCase().replace(/ё/g, "е")
const unavailable = (url: string, reason: string): Reading => ({
  at: new Date().toISOString(),
  url,
  unavailable: reason,
})
export function readHtml(
  url: string,
  html: string,
  phrase = "",
  collect?: (text: string, blocks?: string[]) => void,
  links?: string[],
): Reading {
  const $ = load(html)
  if (links)
    $("a[href]")
      .slice(0, 500)
      .each((_, el) => {
        links.push($(el).attr("href") || "")
      })
  const title = trim($("title").first().text()).slice(0, 180)
  $("script,style,noscript,svg,template,nav,footer,aside,form,[hidden],[aria-hidden=true],[inert]").remove()
  $("[style]").each((_, el) => {
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test($(el).attr("style") || "")) $(el).remove()
  })
  const main = $("article").length === 1 ? $("article") : $("main").length ? $("main").first() : $("body")
  const h1 = trim($("h1").first().text()).slice(0, 180)
  const paragraphs = main
    .find("p,li,td,dd,blockquote")
    .slice(0, 1500)
    .toArray()
    .map((e) => trim($(e).text()).slice(0, 3000))
    .filter(Boolean)
  const intro = paragraphs
    .slice(0, 3)
    .find((s) => s.length >= 65)
    ?.slice(0, 220)
  const blocks = collect ? main.find("h2,h3,p,li,dd,blockquote,td")
    .slice(0, 500).toArray()
    .filter(el => !$(el).find("p,li,dd,blockquote,td").length)
    .map(el => trim($(el).text())).filter(Boolean) : []
  main.find("p,li,td,div,section,h1,h2,h3,br").after(" ")
  const body = trim(main.text())
  if (body.length < 60 || body.includes("�") || /captcha|just a moment|проверка браузера/i.test(title))
    return unavailable(url, "Не удалось выделить содержимое из HTML.")
  collect?.(body.slice(0, 20000), blocks)
  const found: Reading["found"] = { title: title || undefined, h1: h1 || undefined, intro }
  function proof(re: RegExp) {
    for (const p of paragraphs) {
      const m = p.match(re)
      if (m) return p.slice(Math.max(0, (m.index ?? 0) - 55), (m.index ?? 0) + 100)
    }
  }
  found.price = proof(/(?:\d[\d .,]{0,15}\s*(?:byn|руб|₽|€|\$|usd|eur)|[$€]\s*\d)/i)
  found.example = proof(
    /(?:^|\s)(?:(?:например,|пример\s*[:—]|кейс\s*[:—]|for example,).{25,}|было.{1,60}стало.{6,})/i,
  )
  const table = main
    .find("table")
    .filter((_, t) => $(t).find("tr").length >= 2 && $(t).find("td").length >= 2)
    .first()
  found.comparison = trim(table.text()).slice(0, 150) || undefined
  if (phrase && norm(body).includes(norm(phrase))) found.phrase = phrase
  return {
    url,
    at: new Date().toISOString(),
    title,
    h1,
    intro,
    found,
    hash: createHash("sha256")
      .update(JSON.stringify([title, h1, body]))
      .digest("hex"),
  }
}
export async function inspectLanding(
  raw: string,
  site: string,
  phrase = "",
  collect?: (text: string, blocks?: string[]) => void,
  links?: string[],
): Promise<Reading> {
  try {
    const u = new URL(raw),
      allowedOrigin = new URL(site).origin
    if (
      raw.length > 2048 ||
      !["https:", "http:"].includes(u.protocol) ||
      u.origin !== allowedOrigin ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      u.port ||
      /\/(?:api|admin|my|report|logout|auth)(?:\/|$)/i.test(decodeURIComponent(u.pathname))
    )
      return unavailable(raw, "Нужна публичная страница сайта без параметров.")
    const rules = await fetchPublicPage(allowedOrigin + "/robots.txt", 256000, { allowedOrigin })
    if (
      rules.body.split("\n").some((l) => l.split("*").length > 4) ||
      ![200, 404, 410].includes(rules.status) ||
      (rules.status === 200 && !robotsAllows(rules.body, "KaliGEO-TechnicalAudit", u.pathname))
    )
      return unavailable(raw, "Не удалось подтвердить разрешение обхода robots.txt.")
    const page = await fetchPublicPage(u.href, 1000000, { allowedOrigin })
    if (
      page.status !== 200 ||
      page.url !== u.href ||
      !/^text\/html/i.test(page.headers["content-type"] || "")
    )
      return unavailable(raw, "Нужен прямой адрес HTML-страницы с ответом 200.")
    return readHtml(raw, page.body, phrase, collect, links)
  } catch {
    return unavailable(raw, "Не удалось получить страницу. Повторите проверку позже.")
  }
}
export function recommend(r: Reading, q: string, prior?: Review): Review {
  const base = {
    at: r.at,
    hash: r.hash,
    change:
      prior?.hash && r.hash
        ? prior.hash === r.hash
          ? "Текст и заголовки не изменились."
          : "Содержимое изменилось. Сверьте результат с задачей."
        : undefined,
  }
  if (!r.found)
    return { ...base, advice: r.unavailable || "Проверка недоступна", proof: "Содержание не оценено." }
  const wanted: Check[] = ["title", "h1", "intro"]
  if (/цен[аыуеой]|стоимост|тариф|сколько стоит|pric(e|ing)/i.test(q)) wanted.push("price")
  if (/сравн|лучш|рейтинг|vs\b|compare/i.test(q)) wanted.push("comparison")
  if (/как |почему|что |инструкц|how |what /i.test(q)) wanted.push("example")
  const tips: Record<Check, string> = {
    title: "Добавьте title с названием темы и конкретным результатом для посетителя.",
    h1: "Добавьте видимый H1 с названием услуги или темы.",
    intro: "Под H1 дайте ответ в двух предложениях. Укажите действие и условие его применения.",
    price:
      "Укажите стоимость с валютой, единицу расчёта и что включено. Если цена индивидуальна, приведите пример расчёта.",
    comparison: "Сопоставьте варианты в таблице с одинаковыми критериями и ограничениями.",
    example:
      "В абзацах не найден явный маркер примера. Проверьте раздел по теме запроса. Если примера нет, добавьте разбор с исходными условиями, действием, результатом и ссылкой на источник.",
    phrase: "Проверьте точную формулировку.",
  }
  const check = wanted.find((k) => !r.found?.[k])
  const proof = [
    r.title && r.title !== r.h1 && "Title «" + r.title + "»",
    r.h1 && "H1 «" + r.h1 + "»",
    r.intro && "Начало «" + r.intro + "»",
    ...wanted
      .filter((k) => ["price", "comparison", "example"].includes(k) && r.found?.[k])
      .map((k) => "Фрагмент «" + r.found![k] + "»"),
  ]
    .filter(Boolean)
    .join(" · ")
  return {
    ...base,
    check,
    proof: proof || "В доступном HTML нет заголовка или содержательного вводного абзаца.",
    advice: check
      ? tips[check]
      : "Основные элементы уже есть. Сверьте факты и актуальность примеров перед правкой. ",
  }
}
export function compare(before: Reading, after: Reading, check?: Check) {
  if (!before.hash || !after.hash || before.url !== after.url)
    return "Нет сопоставимых снимков. Внедрение не подтверждено."
  if (before.hash === after.hash) return "Текст и заголовки без изменений. Внедрение не подтверждено."
  if (!check) return "Содержимое изменилось. Нужна ручная проверка задачи."
  if (before.found?.[check]) return "Признак уже присутствовал до правки. Нужна ручная проверка."
  const proof = after.found?.[check]
  return proof
    ? "Новый признак найден в HTML · «" + proof + "». Проверьте качество вручную."
    : "Страница изменилась, ожидаемый признак не найден."
}
export async function enrich(s: Snapshot, site: string, old?: Snapshot) {
  const candidates = opportunities(s)
    .slice(0, 5)
    .filter((r) => r.page)
  const urls = [...new Set(candidates.map((r) => r.page!))].slice(0, 3)
  await Promise.all(
    urls.map(async (url) => {
      const reading = await inspectLanding(url, site)
      for (const row of s.rows)
        if (row.page === url) {
          row.review = recommend(
            reading,
            row.query,
            old?.rows.find((x) => x.query === row.query && x.page === url)?.review,
          )
        }
    }),
  )
}
