import { AsyncLocalStorage } from "node:async_hooks"
import type { LanguageModelMiddleware } from "ai"

const routing = new AsyncLocalStorage<string>()
export const fallbackFrom = () => routing.getStore()
export function asBackup<T>(source: string, work: () => T): T {
  return routing.run(source, work)
}

// Only explicit provider outages are retryable. Never retry a budget refusal,
// a content policy response, a malformed request or a cancelled operation.
export function providerUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const e = error as Error & { statusCode?: number; status?: number; isRetryable?: boolean }
  const code = e.statusCode ?? e.status
  if (e.name === "AbortError" || e.name === "TimeoutError") return false
  if (code === 400) return /credit balance is too low|insufficient_quota|API_KEY_INVALID/i.test(e.message)
  if (code !== undefined) return [401, 402, 408, 429, 500, 502, 503, 504, 529].includes(code)
  return e.name === "AI_LoadAPIKeyError" || (e.name === "AI_APICallError" && e.isRetryable === true)
}

type Model = Parameters<NonNullable<LanguageModelMiddleware["wrapGenerate"]>>[0]["model"]
export function backupMiddleware(backup: Model): LanguageModelMiddleware {
  return {
    specificationVersion: "v3",
    async wrapGenerate({ doGenerate, params, model }) {
      try {
        return await doGenerate()
      } catch (error) {
        if (params.abortSignal?.aborted || !providerUnavailable(error)) throw error
        return asBackup(model.modelId, () => backup.doGenerate({ ...params, providerOptions: undefined }))
      }
    },
    // Never replay an open stream or an already executed tool.
    async wrapStream({ doStream, params, model }) {
      try {
        return await doStream()
      } catch (error) {
        if (params.abortSignal?.aborted || !providerUnavailable(error)) throw error
        return asBackup(model.modelId, () => backup.doStream({ ...params, providerOptions: undefined }))
      }
    },
  }
}
