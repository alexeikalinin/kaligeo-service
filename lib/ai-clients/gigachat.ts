import { createHmac } from "node:crypto"
import { PLATFORM_NAMES } from "../report/platform-labels"
import { responseMetadata } from "./response-metadata"
import { MEASUREMENT_CONFIG } from "./measurement-config"
import { captureAiUsage } from "../analysis/ai-meter"
import type { AIClient,QueryOptions,MeasuredResponse } from "./types"
import { AUDIT_SYSTEM_PROMPT } from "./types"

// Credentials may only go to the provider or the pinned shared KaliGEO host.
function endpoint(action:"oauth"|"chat") {
  const base = "https://93-125-82-204.sslip.io"
  const headers:Record<string,string> = {}
  if (process.env.YANDEX_RELAY_URL === base + "/relay/yandexgpt" && process.env.YANDEX_RELAY_SECRET) {
    headers["X-Geo-Proof"] = createHmac("sha256",process.env.YANDEX_RELAY_SECRET).update("kaligeo-gigachat-v1").digest("hex")
    return {url:base+"/relay/gigachat/"+action, headers}
  }
  return {url:action==="oauth" ? "https://ngw.devices.sberbank.ru:9443/api/v2/oauth" : "https://api.giga.chat/v1/chat/completions",headers}
}

interface GigaChatToken {
  value: string
  expiresAt: number
}

let cachedToken: GigaChatToken | null = null

async function getAccessToken(signal?:AbortSignal): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.value
  }

  const clientId = process.env.GIGACHAT_CLIENT_ID
  const clientSecret = process.env.GIGACHAT_CLIENT_SECRET

  if (!clientId || !clientSecret) throw new Error("GigaChat credentials not configured")

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64")

  // Keep the runtime trust store in effect for both OAuth and inference.
  // Changing NODE_TLS_REJECT_UNAUTHORIZED here would weaken concurrent providers too.
  const auth=endpoint("oauth")
  const res = await fetch(auth.url, {
    redirect:"error",
    method: "POST",
    signal,
    headers: {
      ...auth.headers,
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
      RqUID: crypto.randomUUID(),
    },
    body: "scope=GIGACHAT_API_PERS",
  })
  if (!res.ok) {
    throw new Error(`GigaChat OAuth error ${res.status}`)
  }
  const data = await res.json() as { access_token: string; expires_at: number }

  cachedToken = { value: data.access_token, expiresAt: data.expires_at }
  return data.access_token
}

async function measured(prompt:string,systemPrompt=AUDIT_SYSTEM_PROMPT,options?:QueryOptions):Promise<MeasuredResponse> {
    const token = await getAccessToken(options?.signal)

    const chat=endpoint("chat")
    const response = await fetch(
      chat.url,
      {
        redirect:"error",
        method: "POST",
        signal:options?.signal,
        headers: {
          ...chat.headers,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: MEASUREMENT_CONFIG.GIGACHAT.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt },
          ],
          max_tokens: MEASUREMENT_CONFIG.GIGACHAT.maxOutputTokens,
          temperature: MEASUREMENT_CONFIG.GIGACHAT.temperature,
        }),
      }
    )

    if (!response.ok) {
      throw new Error(`GigaChat error ${response.status}`)
    }

    const data = await response.json()
    captureAiUsage({inputTokens:data.usage?.prompt_tokens,outputTokens:data.usage?.completion_tokens})
    return {response:data.choices?.[0]?.message?.content??"",metadata:responseMetadata({dialect:"gigachat",model:data.model,id:response.headers.get("x-request-id"),responseId:data.id,finishReason:data.choices?.[0]?.finish_reason,inputTokens:data.usage?.prompt_tokens,outputTokens:data.usage?.completion_tokens})}
}
export const gigachatClient:AIClient={name: PLATFORM_NAMES.GIGACHAT,isConfigured:()=>!!(process.env.GIGACHAT_CLIENT_ID && process.env.GIGACHAT_CLIENT_SECRET),queryMeasured:measured,async query(p,s,o){return(await measured(p,s,o)).response}}
