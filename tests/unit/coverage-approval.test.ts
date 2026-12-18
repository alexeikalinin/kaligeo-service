import { it, expect } from "vitest"
import { coverageJob } from "../fixtures/panel-coverage"
import { attestCoverage, coverageProposal } from "@/lib/coverage/approval"
import { approvedMonitoringPanel } from "@/lib/analysis/monitoring-panel"
it("binds operator consent to an exact panel without approving on preview", () => {
  const { analysisSnapshot, generatedQueries } = coverageJob()
  const draft = coverageProposal(analysisSnapshot, generatedQueries)!
  expect(draft.groups).toHaveLength(2)
  expect(analysisSnapshot).not.toHaveProperty("panelCoverage")
  expect(() => attestCoverage(analysisSnapshot, generatedQueries, draft.hash, false)).toThrow()
  expect(() => attestCoverage(analysisSnapshot, generatedQueries, "stale", true)).toThrow()
  const panelCoverage = attestCoverage(analysisSnapshot, generatedQueries, draft.hash, true)
  expect(
    approvedMonitoringPanel({ ...analysisSnapshot, panelCoverage }, generatedQueries)?.cards,
  ).toHaveLength(2)
  expect(coverageProposal({ ...analysisSnapshot, panelCoverage }, generatedQueries)).toBeNull()
})
