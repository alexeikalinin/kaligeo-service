import { PLATFORM_NAMES as PLATFORM_LABELS } from "@/lib/report/platform-labels"
export interface PlatformInsight {
  platform: string
  score: number
  insight: string
  topSignal: string
  yourStatus: "strong" | "average" | "weak"
  actionHint: string
}

interface PlatformIntelligenceProps {
  insights: PlatformInsight[]
}

const STATUS_COLOR: Record<PlatformInsight["yourStatus"], string> = {
  strong:  "#16a34a",
  average: "#f59e0b",
  weak:    "#ef4444",
}

const STATUS_LABEL: Record<PlatformInsight["yourStatus"], string> = {
  strong:  "Высокий индекс",
  average: "Средний индекс",
  weak:    "Низкий индекс",
}

function getStaticData(platform: string) {
  return {
    insight: `${PLATFORM_LABELS[platform]??platform} обозначает API-адаптер. Модель и наличие поиска для конкретного замера смотрите в сохранённом паспорте. Ответы пользовательского приложения могут отличаться.`,
    topSignal: "Режим измерения и исходные ответы",
    actionHint: "Проверьте, на каких вопросах отсутствует целевая сущность и какие источники сохранены. Причина отсутствия и эффект правки требуют отдельных доказательств и повторного измерения.",
  }
}

export function PlatformIntelligence({ insights }: PlatformIntelligenceProps) {
  if (insights.length === 0) return null

  return (
    <section>
      <p className="t-eyebrow mb-1">Условия измерения</p>
      <h2
        className="text-lg font-bold mb-1"
        style={{ fontFamily: "var(--font-serif)", color: "var(--ink)" }}
      >
        Как читать результаты API-режимов
      </h2>
      <p className="text-sm mb-6" style={{ color: "var(--ink-3)" }}>
        Результат относится к выбранным вопросам и режимам. По одному баллу нельзя установить причины различий.
      </p>

      <div className="flex flex-col gap-3">
        {insights.map((insight) => {
          const staticData = getStaticData(insight.platform)
          const statusColor = STATUS_COLOR[insight.yourStatus]
          const insightText = insight.insight || staticData.insight
          const topSignal = insight.topSignal || staticData.topSignal
          const actionHint = insight.actionHint || staticData.actionHint

          return (
            <div
              key={insight.platform}
              className="rounded-xl overflow-hidden"
              style={{
                border: "1px solid var(--rule)",
                background: "var(--bone-2)",
                borderLeft: `4px solid ${statusColor}`,
              }}
            >
              <div className="px-5 py-4">
                {/* Header row */}
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <h3
                      className="font-bold"
                      style={{ color: "var(--ink)", fontFamily: "var(--font-serif)" }}
                    >
                      {PLATFORM_LABELS[insight.platform] ?? insight.platform}
                    </h3>
                    <span
                      className="monotag"
                      style={{
                        background: statusColor,
                        borderColor: statusColor,
                        color: "#fff",
                        fontSize: "9px",
                        padding: "2px 6px",
                      }}
                    >
                      {STATUS_LABEL[insight.yourStatus]}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="text-2xl font-bold"
                      style={{ fontFamily: "var(--font-mono)", color: statusColor }}
                    >
                      {insight.score}
                    </span>
                    <span className="text-xs" style={{ color: "var(--ink-3)" }}>/100</span>
                  </div>
                </div>

                {/* Insight text */}
                <p className="text-sm mb-3" style={{ color: "var(--ink-2)" }}>
                  {insightText}
                </p>

                {/* Top signal */}
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-xs" style={{ color: "var(--ink-3)" }}>
                    Что проверить:
                  </span>
                  <span className="monotag">
                    ⚡ {topSignal}
                  </span>
                </div>

                {/* Action hint */}
                <div
                  className="rounded-lg px-3 py-2.5 text-xs leading-relaxed"
                  style={{
                    borderLeft: "3px solid var(--accent)",
                    background: "var(--bone)",
                    color: "var(--ink-2)",
                  }}
                >
                  <span
                    className="font-medium"
                    style={{ color: "var(--ink)", fontFamily: "var(--font-mono)", fontSize: "10px" }}
                  >
                    ЧТО СДЕЛАТЬ ·{" "}
                  </span>
                  {actionHint}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
