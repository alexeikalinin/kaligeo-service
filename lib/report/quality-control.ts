import {unsupportedPromise} from "./claim-check"
import { editorialOf, itemsOf } from "./editorial"
import type { RepeatPanel } from "../analysis/paid-series"

export function qualityControl(snapshot: unknown) {
  const panel = (snapshot as { analysisStages?: { repeats?: { value?: RepeatPanel } } } | null)
    ?.analysisStages?.repeats?.value
  if (!panel) return
  const plan = editorialOf(snapshot)
  const drafts = plan ? itemsOf(plan).filter((x) => x.draft) : []
  const issues: string[] = [],
    critical: string[] = []
  if(drafts.some(({draft:d})=>d&&unsupportedPromise([d.heading,d.copy,d.faq].join("\n"),d.quote??"")))critical.push("Неподтверждённое коммерческое обещание.")
  if(plan?.articles?.some(article=>{
    const ref=drafts.find(r=>r.draft?.url===article.url)?.draft?.quote
    return !ref||unsupportedPromise([article.title,...article.paragraphs].join("\n"),ref)
  })) critical.push("Проверьте источник статьи, адреса и условия обслуживания.")
  let score = 100
  function check(ok: boolean, points: number, problem: string) {
    if (!ok) {
      score -= points
      issues.push(problem)
    }
  }
  const valid = panel.cells.filter((c) => c.complete)
  if (
    !panel.cells.length ||
    panel.cells.some((c) => c.count > panel.trials || c.hits > c.count || c.hits < 0)
  )
    critical.push("Перепроверьте счётчики серий.")
  if (drafts.some((x) => !x.draft?.quote || !x.draft.url || !x.draft.metric))
    critical.push("Нет подтверждения источника или способа проверки текста.")
  check(
    valid.length === panel.cells.length && panel.online.every((x) => x.complete),
    20,
    "Есть неполные серии или нет подтверждения веб-поиска.",
  )
  check(
    !!plan?.plan?.compared || !!(snapshot as { sourceComparisons?: unknown[] }).sourceComparisons?.length,
    15,
    "Не подтверждено сравнение страниц конкурентов.",
  )
  check(
    drafts.length > 0 && !!plan?.articles?.length && drafts.every((d) => d.review === "pass"),
    15,
    "Нужна редакторская проверка текстов.",
  )
  check(
    drafts.length > 0 && drafts.every((d) => !!d.focus?.query),
    15,
    "Нет привязки части правок к вопросам.",
  )
  check(
    drafts.length > 0 && drafts.every((d) => !!d.due && !!d.draft?.placement),
    15,
    "Проверьте сроки и места внедрения.",
  )
  check(panel.sources.length > 0, 10, "Нет прямых ссылок из поисковых ответов.")
  check(
    drafts.length > 0 && new Set(drafts.map((d) => d.draft!.heading)).size === drafts.length,
    10,
    "Нет готового текста или повторяются заголовки.",
  )
  return { score, issues, critical, needsReview: critical.length > 0 || score < 95 }
}
