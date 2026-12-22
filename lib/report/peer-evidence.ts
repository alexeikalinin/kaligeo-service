import { literalMention } from "../analysis/entity-visibility"
import { answerExcerpt } from "./answer-excerpt"
import { PLATFORM_NAMES } from "./platform-labels"

type Answer = { platform: string; query: string; response: string }
export type PeerSignal = { name: string; platform: string; excerpt: string; url?: string }
export type PeerReview = {
  signal: PeerSignal
  ownQuote: string
  quote?: string
  hypothesis: string
  action: string
  verify: string
}
const clean = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]/gu, "")

// Match only supplied names or exact public hosts. A page selected by search
// is a comparison source, never evidence that a model cited it.
export function peerSignals(query: string, rows: Answer[], names: string[], urls: string[], own: string) {
  const hosts = urls.map((url) => ({ url, name: new URL(url).hostname.replace(/^www\./, "") }))
  const candidates = new Map<string, string | undefined>()
  for (const { name, url } of hosts)
    if (clean(name.split(".")[0]) !== clean(own ?? "")) candidates.set(name, url)
  for (const raw of names) {
    const name = raw
      .trim()
      .replace(/^https?:\/\/(?:www\.)?/i, "")
      .split("/")[0]
    if (
      name.length < 3 ||
      name.length > 90 ||
      !/^[\p{L}\d][\p{L}\d .&+-]*$/u.test(name) ||
      clean(name) === clean(own ?? "") ||
      clean(name.split(".")[0]) === clean(own ?? "")
    )
      continue
    const match = hosts.filter(
      (h) => h.name === name.toLowerCase() || clean(h.name.split(".")[0]) === clean(name),
    )
    if (!candidates.has(name)) candidates.set(name, match.length === 1 ? match[0].url : undefined)
  }
  const found: PeerSignal[] = []
  for (const row of rows) {
    if (row.query !== query || !row.response.trim()) continue
    for (const [name, url] of candidates) {
      if (literalMention(row.response, name) < 0) continue
      const excerpt = answerExcerpt(row.response, name)
      if (
        literalMention(excerpt, name) < 0 ||
        excerpt.length > 260 ||
        /https?:|@|[<>]|(?:^|\s)(?:не (?:рекомендую|советую|подходит)|нет (?:данных|информации)|не стоит|avoid|do not recommend)/iu.test(
          excerpt,
        )
      )
        continue
      if (
        excerpt.length < name.length + 18 ||
        /отсутствует|не (?:предлагает|обеспечивает|предоставляет|доставляет)| или |^(?:[#*0-9. ]*)[\p{L}\d.-]+ +[/] +[\p{L}\d.-]+/iu.test(
          excerpt,
        )
      )
        continue
      if (
        [...candidates.keys()].some(
          (other) =>
            other !== name &&
            !other.toLowerCase().includes(name.toLowerCase()) &&
            !name.toLowerCase().includes(other.toLowerCase()) &&
            literalMention(excerpt, other) >= 0,
        )
      )
        continue
      if (found.some((x) => x.platform === row.platform && x.excerpt === excerpt)) continue
      found.push({ name, platform: row.platform, excerpt, url })
    }
  }
  const score = (s: PeerSignal) =>
    (s.url ? 10 : 0) +
    (/рекомендую|советую|подходит|позволяет|показывает|отслеживает|предлагает/i.test(s.excerpt) ? 4 : 0) +
    Math.min(3, s.excerpt.length / 60)
  return found
    .sort(
      (a, b) => score(b) - score(a) || a.name.localeCompare(b.name) || a.platform.localeCompare(b.platform),
    )
    .slice(0, 5)
}

export function evidenceLines(review: PeerReview) {
  const { signal, hypothesis, action, verify } = review
  return [
    (PLATFORM_NAMES[signal.platform] ?? signal.platform) +
      (/рекомендую|советую|рекомендуем|советуем/iu.test(signal.excerpt) &&
      !/не совет|не рекоменд/iu.test(signal.excerpt)
        ? " · в ответе есть прямой совет · "
        : " · упоминание в ответе · ") +
      "«" +
      signal.excerpt +
      "»",
    "Что может быть важно покупателю. " + hypothesis,
    "Что изменить — " + action,
    "Проверка — " + verify,
  ]
}

export function peerCounts(review: PeerReview, query: string, rows: Answer[], previous?: Answer[]) {
  const { name, platform, excerpt } = review.signal
  const answers = rows.filter((r) => r.query === query && r.response.trim())
  if (
    !answers.some(
      (r) =>
        r.platform === platform &&
        literalMention(r.response, name) >= 0 &&
        answerExcerpt(r.response, name) === excerpt,
    )
  )
    return
  const count = (arr: Answer[]) => arr.filter((r) => literalMention(r.response, name) >= 0).length
  const prior = previous?.filter((r) => r.query === query && r.response.trim())
  const same =
    prior?.length === answers.length &&
    answers.every((a) => prior.filter((p) => p.platform === a.platform).length === 1)
  return (
    name +
    " — " +
    (same ? count(prior) + "/" + prior.length + " → " : "") +
    count(answers) +
    "/" +
    answers.length +
    " ответов. Учитываются и нейтральные упоминания."
  )
}
