import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import { summarizeModelIdentity } from "@/lib/analysis/model-identity"
/** Synthetic observed IDs for comparability tests, never a fallback in product code. */
export function measuredSnapshot(platforms: string[] = ["CHATGPT"], queries: string[] = ["q"]) {
  const measurementPassport = createMeasurementPassport(platforms, queries)
  const modelIdentity = summarizeModelIdentity(platforms, queries, measurementPassport.hash,
    platforms.flatMap(platform => queries.map(query => ({ platform, query, status: "COMPLETED", sourceEvidence: { responseMetadata: { resolvedModel: `fixture-${platform}` } } }))))
  return { measurementPassport, modelIdentity }
}
