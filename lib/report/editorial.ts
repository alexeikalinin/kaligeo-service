import type { Draft } from "../search/editor"
export type Editorial = {
  version: 1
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
  return [d.placement, publicationText(d), d.metric].join("\n\n")
}
