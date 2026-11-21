import type { ResponseMetadata, SearchExecutionEvidence } from "../ai-clients/types"
import { extractMentions } from "./extract-mentions"
export interface SourceEvidence {
  version: "source-evidence-v1"
  searchExecution?: SearchExecutionEvidence
  responseMetadata?: ResponseMetadata
  nativeStatus?: "available" | "missing" | "unsupported"
  nativeSupported: boolean
  links: { url: string; origin: "provider_citation" | "text_url"; claimVerified: false }[]
}
function validUrls(values: unknown[]): string[] {
  return [...new Set(values.filter((v): v is string => {
    if (typeof v !== "string") return false
    try { return ["http:", "https:"].includes(new URL(v).protocol) } catch { return false }
  }))]
}
export function buildSourceEvidence(response: string, citations?: string[], nativeExpected = false): SourceEvidence {
  const native = validUrls(citations ?? [])
  const text = validUrls(extractMentions(response, "__unused__", "https://unused.invalid", []).sources)
  return { version: "source-evidence-v1", nativeSupported: citations !== undefined || nativeExpected, nativeStatus: citations !== undefined ? "available" : nativeExpected ? "missing" : "unsupported",
    links: [...native.map(url => ({ url, origin: "provider_citation" as const, claimVerified: false as const })),
      ...text.map(url => ({ url, origin: "text_url" as const, claimVerified: false as const }))] }
}
