import { PLATFORM_NAMES as PLATFORM_LABELS } from "@/lib/report/platform-labels"
export interface VerbatimQuote {
  platform: string
  query: string
  excerpt: string
  brandsMentioned: string[]
  isOurs: boolean
}

interface VerbatimInsightsProps {
  quotes: VerbatimQuote[]
  companyName: string
}

function highlightExcerpt(
  excerpt: string,
  brandsMentioned: string[],
  companyName: string
): React.ReactNode[] {
  // Build list: our brand + other brands
  const allBrands = brandsMentioned.slice()
  if (!allBrands.includes(companyName)) {
    // still we need to highlight it if found in text
    allBrands.unshift(companyName)
  }

  // Sort by length desc to match longer names first
  const sorted = [...allBrands].sort((a, b) => b.length - a.length)

  // Split text by brand occurrences
  const pattern = new RegExp(`(${sorted.map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi")
  const parts = excerpt.split(pattern)

  return parts.map((part, i) => {
    const isOurBrand = part.toLowerCase() === companyName.toLowerCase()
    const isOtherBrand = brandsMentioned.some(
      (b) => b.toLowerCase() === part.toLowerCase() && !isOurBrand
    )

    if (isOurBrand) {
      return (
        <mark
          key={i}
          style={{ background: "#bbf7d0", color: "var(--ink)", borderRadius: "2px", padding: "0 2px" }}
        >
          {part}
        </mark>
      )
    }
    if (isOtherBrand) {
      return (
        <mark
          key={i}
          style={{ background: "#fef08a", color: "var(--ink)", borderRadius: "2px", padding: "0 2px" }}
        >
          {part}
        </mark>
      )
    }
    return <span key={i}>{part}</span>
  })
}

export function VerbatimInsights({ quotes, companyName }: VerbatimInsightsProps) {
  if(!quotes.length)return <section><h2>Подтверждающие фрагменты</h2><p>Сохранённые фрагменты ответов отсутствуют. Демонстрационные ответы не подставляются.</p></section>
  const displayQuotes = quotes

  return (
    <section>
      <p className="t-eyebrow mb-1">Реальные ответы AI</p>
      <h2
        className="text-lg font-bold mb-1"
        style={{ fontFamily: "var(--font-serif)", color: "var(--ink)" }}
      >
        Дословно: ответы на вопросы аудита
      </h2>
      <p className="text-xs mb-5" style={{color:"var(--ink-3)"}}>Фрагменты сохранённых API-ответов на вопросы этого аудита. Упоминания и утверждения моделей не проверены как факты автоматически.</p>

      <div
        className="grid gap-4"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}
      >
        {displayQuotes.map((quote, idx) => (
          <div
            key={idx}
            className="rounded-xl p-5"
            style={{
              background: "var(--bone-2)",
              border: "1px solid var(--rule)",
              position: "relative",
            }}
          >
            {/* Query */}
            <div className="flex items-start gap-2 mb-3">
              <span
                className="text-xs shrink-0 mt-0.5"
                style={{ color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}
              >
                ↳
              </span>
              <p
                className="text-xs italic"
                style={{ color: "var(--ink-2)" }}
              >
                «{quote.query}»
              </p>
            </div>

            {/* Platform tag */}
            <div className="flex items-center gap-2 mb-3">
              <span className="monotag">
                {PLATFORM_LABELS[quote.platform] ?? quote.platform}
              </span>
            </div>

            {/* Excerpt */}
            <p className="text-sm leading-relaxed mb-3" style={{ color: "var(--ink)" }}>
              {highlightExcerpt(quote.excerpt, quote.brandsMentioned, companyName)}
            </p>

            {/* Our brand presence */}
            {!quote.isOurs && (
              <p
                className="text-xs"
                style={{
                  color: "var(--ink-3)",
                  fontFamily: "var(--font-mono)",
                  fontSize: "10px",
                  letterSpacing: "0.05em",
                }}
              >
                ✗ Ваш бренд не упомянут
              </p>
            )}

            {/* Mentioned brands bar */}
            {quote.brandsMentioned.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {quote.brandsMentioned.map((b) => (
                  <span
                    key={b}
                    className="monotag"
                    style={{
                      fontSize: "9px",
                      padding: "2px 5px",
                      background:
                        b.toLowerCase() === companyName.toLowerCase() ? "#bbf7d0" : "#fef08a",
                      borderColor:
                        b.toLowerCase() === companyName.toLowerCase() ? "#86efac" : "#fde047",
                      color: "var(--accent-ink)",
                    }}
                  >
                    {b}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
