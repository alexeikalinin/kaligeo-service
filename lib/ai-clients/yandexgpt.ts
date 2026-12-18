import { PLATFORM_NAMES } from "../report/platform-labels"
import { parseRelayResponse } from "./relay-metadata"
import { MEASUREMENT_CONFIG } from "./measurement-config"
import { captureAiUsage } from "../analysis/ai-meter"
import type { AIClient,QueryOptions,MeasuredResponse } from "./types"
import { AUDIT_SYSTEM_PROMPT } from "./types"

// The externally configured relay must preserve actual provider response metadata.
async function measured(prompt:string,systemPrompt=AUDIT_SYSTEM_PROMPT,options?:QueryOptions):Promise<MeasuredResponse> {
    const relayUrl = process.env.YANDEX_RELAY_URL
    const relaySecret = process.env.YANDEX_RELAY_SECRET

    if (!relayUrl || !relaySecret) throw new Error("YandexGPT relay not configured")

    const response = await fetch(relayUrl, {
      method: "POST",
      signal:options?.signal,
      headers: {
        "X-Relay-Secret": relaySecret,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MEASUREMENT_CONFIG.YANDEXGPT.model,
        prompt,
        systemPrompt,
        temperature: MEASUREMENT_CONFIG.YANDEXGPT.temperature,
        maxTokens: MEASUREMENT_CONFIG.YANDEXGPT.maxOutputTokens,
      }),
    })

    if (!response.ok) throw new Error("YandexGPT relay HTTP " + response.status)

    const measured = parseRelayResponse(await response.json(), response.headers.get("x-request-id"))
    captureAiUsage({inputTokens:measured.metadata.inputTokens??undefined,outputTokens:measured.metadata.outputTokens??undefined})
    return measured
}
export const yandexgptClient:AIClient={name: PLATFORM_NAMES.YANDEXGPT,isConfigured:()=>!!(process.env.YANDEX_RELAY_URL && process.env.YANDEX_RELAY_SECRET),queryMeasured:measured,async query(p,s,o){return(await measured(p,s,o)).response}}
