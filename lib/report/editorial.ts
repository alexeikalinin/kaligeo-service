import type { Draft } from "../search/editor"
export type Editorial = {
  version: 1
  publications?: import("../analysis/external-publications").Findings
  more?: Editorial[]
  plan?: { days: number; pages: number; peers: number; compared: number; reviewed: number }
  weight?: number
  priority?: string
  due?: string
  timing?: string
  effort?: string
  reason?: string
  focus?: { query: string; evidence: string; check: string }
  draft?: Draft
  check?: string
  note?: string
  previous?: string
}
export function editorialOf(snapshot: unknown): Editorial | undefined {
  const item = (snapshot as { analysisStages?: { editorial?: { value?: Editorial } } } | null)?.analysisStages
    ?.editorial?.value
  return item?.version === 1 ? item : undefined
}
export function publicationText(d: Draft) {
  return [d.heading, d.copy, d.faq].join("\n\n")
}
export function editorialAction(d: Draft) {
  const action = [d.comparison?.action,d.placement].filter(Boolean).join(" ")
  const task = ["Что сделать — " + action, publicationText(d), "Как проверить — " + d.metric].join("\n\n")
  if (task.length <= 3200) return task
  return ["Что сделать — " + action,d.heading,d.copy,"Как проверить — " + d.metric].join("\n\n")
}

export function itemsOf(e: Editorial) {
  return [e, ...(e.more ?? [])]
}
export function summaryOf(e: Editorial) {
  const p = e.plan
  if (!p) return ""
  return (
    "План на " +
    p.days +
    " дней · Страницы " +
    p.reviewed +
    "/" +
    p.pages +
    " · Источники сравнения " +
    p.compared +
    "/" +
    p.peers +
    " · Тексты " +
    itemsOf(e).filter((x) => x.draft).length +
    "/" +
    p.pages
  )
}
export function priorityOf(e: Editorial) {
  return [e.timing, e.priority && "Приоритет — " + e.priority, e.effort].filter(Boolean).join(" · ")
}
export function scopeFor(tier: string) {
  if (["ADVANCED", "MONITOR_AGENT"].includes(tier)) return { pages: 7, peers: 5, days: 90 }
  if (["STANDARD", "MONITOR_PRO"].includes(tier)) return { pages: 3, peers: 3, days: 30 }
  return { pages: 1, peers: 2, days: 7 }
}

export function scopeLabel(tier: string) {
  const { days, pages, peers } = scopeFor(tier)
  const texts =
    pages === 1
      ? "1 страница и 1 текст"
      : pages === 3
        ? "до 3 страниц и 3 текстов"
        : "до 7 страниц и 7 текстов"
  return (
    texts +
    " · до " +
    peers +
    " сайтов для сравнения · план на " +
    days +
    " дней" +
    (tier.startsWith("MONITOR_") ? " с ежемесячной проверкой" : "")
  )
}

export function schedule(items: Editorial[], site: string, at: Date, days: number) {
  const effort = (row: Editorial) => (row.draft?.copy.length ?? 0) + (row.draft?.faq.length ?? 0)
  const main = (row: Editorial) => row.draft?.url === site
  items.sort(
    (a, b) => (b.weight ?? 0) - (a.weight ?? 0) || Number(main(b)) - Number(main(a)) || effort(a) - effort(b),
  )
  items.forEach((item, i) => {
    const due = [7, 14, 30, 45, 60, 75, 90][i]
    item.timing = "До " + due + "-го дня"
    item.due = new Date(at.getTime() + due * 86400000).toISOString().slice(0, 10)
    const size = effort(item)
    if (days > 7) {
      item.effort = (size > 750 ? "Редактор и эксперт" : "Редактор") + " · " + size + " зн."
      item.reason = [
        item.reason,
        main(item)
          ? "Стартовая страница аудита."
          : (item.weight ?? 0) >= 10
            ? "Восстановите потерянное упоминание."
            : "При равном пробеле начинаем с меньшей правки.",
      ].join(" ")
    }
    item.priority =
      (item.weight ?? 0) >= 10
        ? "Срочно"
        : (item.weight ?? 0) === 0
          ? "Проверка"
          : i === 0
            ? "В первую очередь"
            : i < 3
              ? "Следующий этап"
              : "Планово"
  })
  return items
}
