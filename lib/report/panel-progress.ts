import type { RepeatPanel } from "../analysis/paid-series"
export function panelProgress(snapshot: unknown, prior?: unknown) {
  const read = (x: unknown) =>
    (x as { analysisStages?: { repeats?: { value?: RepeatPanel } } } | null)?.analysisStages?.repeats?.value
  const panel = read(snapshot),
    previous = read(prior)
  if (!panel?.cells?.length) return
  const full = panel.cells.filter((c) => c.complete)
  const mixed = full.filter((c) => c.hits && c.hits < c.count)
  const same =
    previous?.trials === panel.trials
      ? full.flatMap((c) => {
          const before = previous.cells.find(
            (x) =>
              x.query === c.query &&
              x.platform === c.platform &&
              x.complete &&
              c.models.length === 1 &&
              c.models[0] === x.models[0],
          )
          return before ? [c.hits - before.hits] : []
        })
      : []
  return {
    trials: panel.trials,
    expected: panel.cells.length,
    full: full.length,
    mixed: mixed.length,
    matched: same.length,
    up: same.filter((x) => x > 0).length,
    down: same.filter((x) => x < 0).length,
  }
}
