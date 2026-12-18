export type CompletionStatus = "normal" | "truncated" | "refusal" | "filtered" | "tool_call" | "unknown"
export interface ResponseMetadata {
  completionStatus?: CompletionStatus
  filterReason?: string | null
  resolvedModel: string | null
  requestId: string | null
  responseId: string | null
  finishReason: string | null
  truncated: boolean | null
  refusal: boolean | null
  inputTokens: number | null
  outputTokens: number | null
}
/** Observed provider usage only. This is neither a price estimate nor an invoice. */
export interface SearchBillingEvidence {
  version: "openai-billing-evidence-v1"
  status: "reported" | "unknown"
  serviceTier: string | null
  /** Legacy maximum retention; distinct from the billed cache-write TTL counters. */
  promptCacheRetention: string | null
  inputTokens: number | null
  outputTokens: number | null
  totalTokens: number | null
  cachedInputTokens: number | null
  cacheWriteInputTokens: number | null
  cacheWriteTokensDetails: { ttl30mTokens: number | null; ttl12hTokens: number | null }
  ordinaryInputTokens: number | null
  /** Already included in outputTokens, never an additional output-token charge. */
  reasoningOutputTokens: number | null
  reasons: string[]
}
export interface SearchExecutionEvidence {
  version: "search-execution-v1"
  status: "completed" | "missing" | "failed" | "unknown"
  providerResponseStatus: string | null
  billingEvidence?: SearchBillingEvidence
  providerDiagnostics?: {
    isBulletAnswer: boolean | null
    isAnswerRejected: boolean | null
    problematicAnswer: boolean | null
    fixedMisspellQuery: string | null
    hints: string[]
  }
  calls: { id: string | null; status: string | null; action: string | null; queries: string[]; sources: string[]; sourcesStatus: "available" | "missing" }[]
  citations: { url: string; title: string | null; startIndex: number | null; endIndex: number | null; messageId: string | null; partIndex: number }[]
  annotationStatus: "available" | "missing"
  actualLocation: null
  actualLocale: null
}
export interface MeasuredResponse { response: string; citations?: string[]; metadata: ResponseMetadata; searchExecution?: SearchExecutionEvidence }
export interface QueryOptions { signal?:AbortSignal }
export interface AIClient {
  queryMeasured?(prompt: string, systemPrompt?: string, options?: QueryOptions): Promise<MeasuredResponse>
  name: string
  /** Проверяет наличие необходимых env-переменных. Если false — платформа пропускается в аудите. */
  isConfigured(): boolean
  query(prompt: string, systemPrompt?: string, options?:QueryOptions): Promise<string>
  /**
   * Опциональный метод для платформ, возвращающих структурированные citations (например Perplexity).
   * Если не реализован — execute-queries использует query() + regex-fallback.
   */
  queryWithSources?(prompt: string, systemPrompt?: string,options?:QueryOptions): Promise<{
    response: string
    citations: string[] // URL, возвращённые провайдером; истинность утверждений и связь claim→source не проверены
  }>
}

export interface QueryInput {
  query: string
  companyName: string
  websiteUrl: string
  niche: string
}

export const AUDIT_SYSTEM_PROMPT = `You are a helpful assistant answering user questions about products and services.
Answer naturally and conversationally, as you normally would.
Provide specific recommendations when asked.`
