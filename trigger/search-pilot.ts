import { task } from "@trigger.dev/sdk/v3"
import { runSearchPilot } from "../lib/analysis/search-pilot"
/** Operator opt-in. No cron, customer default selection, or automatic paid live pilot. */
export const searchPilotTask = task({
  id: "search-visibility-pilot", maxDuration: 900, retry: { maxAttempts: 1 },
  run: async (payload: { jobId: string; platform: string; trial?: number }) => runSearchPilot(payload.jobId, payload.platform, payload.trial),
})
