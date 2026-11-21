import { task, schedules } from "@trigger.dev/sdk/v3"
import { prepareRepeatPanel, runNextRepeatWave } from "../lib/analysis/repeat-runner"
import { journalEnabled } from "../lib/analysis/measurement-journal"
import { prisma } from "../lib/prisma"

/** Operator opt-in with an existing explicit per-audit budget. No implicit paid repeats. */
export const prepareMeasurementRepeats = task({
  id: "prepare-measurement-repeats",
  run: async (payload: { jobId: string; trials?: number; intervalHours?: number }) =>
    prepareRepeatPanel(payload.jobId, payload.trials, payload.intervalHours),
})
export const measurementRepeats = schedules.task({
  id: "measurement-repeat-waves",
  cron: "15 * * * *",
  maxDuration: 1800,
  run: async () => {
    if(!journalEnabled())return {enabled:false,checked:0}
    const jobs=await prisma.auditJob.findMany({where:{status:"COMPLETED",analysisSnapshot:{path:["repeatPlan","version"],equals:"repeat-plan-v1"}},select:{id:true}})
    let checked=0
    for(const job of jobs){
      try { await runNextRepeatWave(job.id);checked++ }
      catch { console.error("[measurement-repeats] Repeat wave unavailable",job.id) }
    }
    return {enabled:true,checked}
  },
})
