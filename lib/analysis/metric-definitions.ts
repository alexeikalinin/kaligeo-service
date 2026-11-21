/** Percentage points, never a citation metric. Null means no observations. */
export function mentionRate(mentions: number, answers: number): number | null {
  return answers > 0 ? Math.round(100 * mentions / answers) : null
}
export const MENTION_RATE_LABEL = "Доля ответов с упоминанием"
