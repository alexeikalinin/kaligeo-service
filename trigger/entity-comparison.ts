import { task } from "@trigger.dev/sdk/v3"
import { prepareEntityComparison } from "../lib/analysis/entity-comparison-service"
import type { ComparisonGroupInput } from "../lib/analysis/entity-share-of-voice"
/** Internal operator task; does not call any AI provider. */
export const prepareEntityComparisonTask=task({
 id:"prepare-entity-comparison",
 run:async(payload:{jobId:string;groups:ComparisonGroupInput[]})=>prepareEntityComparison(payload.jobId,payload.groups),
})
