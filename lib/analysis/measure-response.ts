import { isSearchPlatform, SEARCH_MEASUREMENT_CONFIG } from "../ai-clients/search-config"
import { SEARCH_AI_CLIENTS } from "../ai-clients/search-clients"
import { AI_CLIENTS } from "../ai-clients"
import { responseEligibility } from "../ai-clients/response-metadata"
import { measurementConfig, measurementSystemPrompt } from "../ai-clients/measurement-config"
import { meteredAiCall } from "./ai-meter"
import { withInternalUsage } from "./internal-usage"
import { journalEnabled, obtainObservation } from "./measurement-journal"
import { buildSourceEvidence } from "./source-evidence"
export async function measureResponse(jobId:string,platform:string,query:string,trial=0,runKey="audit"){
 const search=isSearchPlatform(platform)
 if(search&&(process.env.SEARCH_PILOT_ENABLED!=="true"||!journalEnabled()||!runKey.startsWith("search:")))throw new Error("Search requires an enabled isolated pilot journal")
 const aiClient=search?SEARCH_AI_CLIENTS[platform]:AI_CLIENTS[platform]
 if(!aiClient)throw new Error("Unknown platform")
 const systemPrompt=measurementSystemPrompt(platform)
 const reserveUsd=search?SEARCH_MEASUREMENT_CONFIG[platform].reserveUsd:0.05
 if(runKey!=="audit"&&!journalEnabled())throw new Error("Monitoring requires journal")
      const request = async () => {
        const options = { signal: AbortSignal.timeout(120_000) }
        let response: string
        let citations: string[] | undefined
        if (aiClient.queryMeasured) {
          const measured = await withInternalUsage(jobId,`platform/${platform}`,()=>meteredAiCall(platform,measurementConfig(platform).model ?? "provider-managed-unversioned",reserveUsd,()=>aiClient.queryMeasured!(query,systemPrompt,options)))
          return { response: measured.response, evidence: { ...buildSourceEvidence(measured.response, measured.citations, measurementConfig(platform).nativeCitations), responseMetadata: measured.metadata, ...(measured.searchExecution ? {searchExecution:measured.searchExecution} : {}) }, observedAt: new Date() }
        }
        if (aiClient.queryWithSources) {
          const structured = await withInternalUsage(jobId,`platform/${platform}`,()=>meteredAiCall(platform,measurementConfig(platform).model ?? "provider-managed-unversioned",reserveUsd,()=>aiClient.queryWithSources!(query, systemPrompt, options)))
          response = structured.response
          citations = structured.citations
        } else {
          response = await withInternalUsage(jobId,`platform/${platform}`,()=>meteredAiCall(platform,measurementConfig(platform).model ?? "provider-managed-unversioned",reserveUsd,()=>aiClient.query(query, systemPrompt, options)))
        }
        if (!response.trim()) throw new Error("Empty AI response")
        return { response, evidence: buildSourceEvidence(response, citations), observedAt: new Date() }
      }
      // Save raw evidence before building the legacy report projection. A retry after
      // projection failure reuses this response instead of paying for it again.
      const answer = journalEnabled() ? await obtainObservation(jobId, platform, query, request, trial, runKey) : await request()
      if(search&&answer.evidence.searchExecution?.status!=="completed")throw new Error("Search execution not confirmed")
      if (answer.evidence.responseMetadata?.truncated) throw new Error("Truncated provider response: not eligible for a complete audit")
      const quality=responseEligibility(answer.evidence.responseMetadata,answer.response)
      if(!quality.mention)throw new Error(`Response not eligible for visibility measurement: ${quality.status}`)
      return answer
}
