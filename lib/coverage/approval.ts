import {
  coverageScope,
  readPanelCoverage,
  validateCoverageGroups,
  applyCoverageOperation,
  coveragePlanHash,
  type CoverageGroup,
} from "./journal"
import { questionHash } from "../questions/review"

// A proposal is never a review. The operator must explicitly attest to the exact version displayed.
function proposal(snapshot: Record<string, unknown>, queries: string[]) {
  const scope = coverageScope(
    { ...snapshot, questionReview: { state: "approved", hash: questionHash(queries) } },
    queries,
  )
  const geos = scope.map.geography.filter((g) => g.confidence === "supported")
  if (!geos.length || snapshot.panelCoverage) return null
  const entries: { group: CoverageGroup; questions: string[]; label: string }[] = []
  for (const c of scope.cards) {
    const metric = c.mentionRule.metric
    if (metric === "recognition") continue
    if (!c.measurementIntent) return null
    const matches =
      geos.length === 1 ? geos : geos.filter((g) => c.query.toLowerCase().includes(g.name.toLowerCase()))
    if (matches.length !== 1) return null
    const group = {
      entityId: c.entityId,
      audienceId: c.audienceId,
      need: c.need,
      intent: c.measurementIntent,
      metric,
      geographyName: matches[0].name,
    }
    let row = entries.find((e) =>
      Object.entries(group).every(([key, v]) => e.group[key as keyof CoverageGroup] === v),
    )
    if (!row) {
      const entity = scope.map.entities.find((e) => e.id === c.entityId)?.name
      const audience = scope.map.audiences.find((a) => a.id === c.audienceId)?.name
      const intent = { comparison: "сравнение", recommendation: "рекомендация", information: "справка" }[
        group.intent
      ]
      row = {
        group: { ...group, id: "scope-" + entries.length, minQuestions: 1 },
        questions: [],
        label: [entity, audience, c.need, intent, group.geographyName].join(" · "),
      }
      entries.push(row)
    }
    row.questions.push(c.query)
  }
  const groups = entries.map((e) => e.group)
  validateCoverageGroups(groups, scope.map)
  return { scope, entries, groups, hash: coveragePlanHash(scope, groups) }
}
export function coverageProposal(snapshot: Record<string, unknown>, queries: unknown) {
  try {
    if (!Array.isArray(queries)) return null
    const draft = proposal(snapshot, queries)
    return draft
      ? { hash: draft.hash, groups: draft.entries.map(({ label, questions }) => ({ label, questions })) }
      : null
  } catch {
    return null
  }
}
export function attestCoverage(
  snapshot: Record<string, unknown>,
  queries: string[],
  hash: unknown,
  attestation: unknown,
) {
  if (attestation !== true) throw Error("Подтвердите соответствие вопросов группам.")
  const draft = proposal(snapshot, queries)
  if (!draft || draft.hash !== hash)
    throw Error("План вопросов изменился. Обновите страницу и проверьте группы.")
  const evidence = {
    reviewerName: "Владелец",
    rationale: "Владелец подтвердил направления, потребности и географию перечисленных вопросов в кабинете.",
    humanAttestation: true as const,
  }
  let saved = applyCoverageOperation(
    readPanelCoverage(snapshot, draft.scope),
    { operation: "set-plan", revision: 0, groups: draft.groups, ...evidence },
    draft.scope,
    "admin-session",
  )
  for (const row of draft.entries)
    for (const query of row.questions) {
      saved = applyCoverageOperation(
        saved,
        {
          operation: "assign-question",
          revision: saved.revision,
          groupId: row.group.id,
          query,
          quote: query,
          ...evidence,
        },
        draft.scope,
        "admin-session",
      )
    }
  return saved
}
