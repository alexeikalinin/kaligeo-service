type Counts = { numerator: number; denominator: number }
// Compute the change before rounding. A different panel size is not a matched comparison.
export function mentionDelta(before: Counts, after: Counts) {
  if (
    before.denominator !== after.denominator ||
    before.denominator <= 0 ||
    ![before, after].every(
      (m) =>
        Number.isSafeInteger(m.denominator) &&
        Number.isSafeInteger(m.numerator) &&
        m.numerator >= 0 &&
        m.numerator <= m.denominator,
    )
  )
    return null
  const difference = after.numerator - before.numerator
  return (Math.sign(difference) * Math.round((1000 * Math.abs(difference)) / before.denominator)) / 10 || 0
}
