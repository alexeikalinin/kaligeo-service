import {scopeLabel} from "@/lib/report/editorial"
import {BY_PRICES} from "@/lib/billing/prices"
import { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { TIER_CONFIG } from "@/lib/gates"
import { marketFromHost } from "@/lib/market"
import { getRegion } from "@/lib/regions"

export const metadata: Metadata = {
  alternates: { canonical: "https://app.kaligeo.by/pricing" },
  title: "Стоимость GEO-аудита и мониторинга упоминаний бренда — KaliGEO",
  openGraph:{title:"Тарифы на GEO-аудит и мониторинг — KaliGEO",description:"Сравните разовые аудиты и ежемесячный мониторинг по числу вопросов, систем и составу отчёта.",url:"https://app.kaligeo.by/pricing",images:["https://kaligeo.by/og-image.png"]},
  description: "Узнайте, насколько ваш бренд виден AI-ассистентам. Разовый аудит или постоянный мониторинг.",
}

const ONE_TIME_TIERS = ["BASIC", "STANDARD", "ADVANCED"] as const
const SUBSCRIPTION_TIERS = ["MONITOR_START", "MONITOR_PRO", "MONITOR_AGENT"] as const

// Features shown on pricing cards (in order)
const ONE_TIME_FEATURES: { key: keyof typeof TIER_CONFIG.BASIC|"fullAnswerJournal"|"addressedActions"; label: string }[] = [
  { key: "queryCount",        label: "Запросов к AI" },
  { key: "hasPdf",            label: "PDF-отчёт" },
  { key: "fullAnswerJournal", label: "Полный журнал вопросов и ответов" },
  { key: "addressedActions",   label: "Адресные действия при наличии доказательств" },
  { key: "hasCompetitorMatrix", label: "Матрица конкурентов" },
  { key: "hasRagSources",     label: "Источники (RAG)" },
  { key: "hasPostAuditChat",  label: "Чат с AI по отчёту" },
  { key: "hasAnalysisAgent",  label: "AI-агент анализа" },
  { key: "hasWebsiteFix",     label: "Исправление сайта AI" },
]

const SUB_FEATURES: { key: keyof typeof TIER_CONFIG.MONITOR_START; label: string }[] = [
  { key: "queryCount",           label: "Запросов к AI" },
  { key: "hasComparison",        label: "Сравнение с прошлым" },
  { key: "hasMonitoringAlerts",  label: "Email-алерты при падении" },
  { key: "hasPdf",               label: "PDF-отчёт" },
  { key: "hasActionPlan",        label: "Адресные рекомендации по evidence" },
  { key: "hasAnalysisAgent",     label: "AI-агент анализа" },
]

function isTicked(val: unknown): boolean {
  if (typeof val === "boolean") return val
  if (typeof val === "number") return true
  return false
}

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ scanId?: string }> }) {
  const { scanId } = await searchParams
  const orderLink = (tier: string) => `/order?tier=${tier}${scanId ? `&scanId=${encodeURIComponent(scanId)}` : ""}`
  const host = (await headers()).get("host")
  const market = marketFromHost(host)
  const isByn = market === "by"
  const prices=getRegion(market).prices

  return (
    <div style={{ background: "var(--bone)", minHeight: "100vh" }}>
      {/* Header */}
      <header style={{ borderBottom: "1px solid var(--rule)", background: "var(--bone)" }}>
        <div
          className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between"
        >
          <Link
            href="/"
            style={{
              fontFamily: "var(--font-mono)",
              fontWeight: 700,
              fontSize: "13px",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--ink)",
              textDecoration: "none",
            }}
          >
            KaliGEO
          </Link>
          <Link
            href="/my/login"
            style={{
              fontSize: "13px",
              color: "var(--ink-3)",
              textDecoration: "none",
            }}
          >
            Личный кабинет →
          </Link>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-6 py-16">
        {/* Hero */}
        <div className="text-center mb-16">
          <p className="t-eyebrow mb-3">Тарифы</p>
          <h1
            style={{
              fontFamily: "var(--font-serif)",
              fontSize: "clamp(32px, 5vw, 52px)",
              fontWeight: 400,
              color: "var(--ink)",
              margin: "0 0 16px",
              lineHeight: 1.15,
            }}
          >
            Платите один раз.<br />Отчёт ваш навсегда.
          </h1>
          <p style={{ fontSize: "16px", color: "var(--ink-3)", maxWidth: "480px", margin: "0 auto" }}>
            Выберите объём разового аудита или подписку на повторные измерения.
          </p>
        </div>

        {/* ── РАЗОВЫЕ АУДИТЫ ── */}
        <div className="mb-4">
          <p
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "11px",
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              color: "var(--ink-3)",
              marginBottom: "16px",
            }}
          >
            Разовый аудит
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {ONE_TIME_TIERS.map((tier) => {
              const cfg = TIER_CONFIG[tier]
              const isPopular = tier === "STANDARD"
              const isPremium = tier === "ADVANCED"
              return (
                <div
                  key={tier}
                  style={{
                    border: `1px solid ${isPopular ? "var(--accent)" : "var(--rule)"}`,
                    borderRadius: "var(--radius-lg)",
                    background: isPremium ? "var(--ink)" : "var(--bone)",
                    padding: "28px 24px",
                    position: "relative",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  {isPopular && (
                    <span
                      style={{
                        position: "absolute",
                        top: "-1px",
                        left: "50%",
                        transform: "translateX(-50%)",
                        background: "var(--accent)",
                        color: "var(--accent-ink)",
                        fontSize: "10px",
                        fontFamily: "var(--font-mono)",
                        fontWeight: 700,
                        letterSpacing: "0.08em",
                        padding: "3px 12px",
                        borderRadius: "0 0 6px 6px",
                      }}
                    >
                      ПОПУЛЯРНЫЙ
                    </span>
                  )}

                  <div style={{ marginBottom: "20px" }}>
                    <p
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "11px",
                        letterSpacing: "0.08em",
                        textTransform: "uppercase",
                        color: isPremium ? "var(--bone-2)" : "var(--ink-3)",
                        marginBottom: "6px",
                      }}
                    >
                      {cfg.displayName}
                    </p>
                    <p
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "32px",
                        fontWeight: 700,
                        color: isPremium ? "var(--bone)" : "var(--ink)",
                        margin: "0 0 4px",
                        lineHeight: 1,
                      }}
                    >
                      {prices[tier.toLowerCase() as keyof typeof prices].label}
                    </p>
                    <p style={{ fontSize: "12px", color: isPremium ? "var(--bone-2)" : "var(--ink-3)" }}>
                      единовременно
                    </p>
                  </div>

                  <ul style={{ flex: 1, listStyle: "none", padding: 0, margin: "0 0 24px", display: "flex", flexDirection: "column", gap: "10px" }}>
                    <li style={{fontSize:13,lineHeight:1.55,fontWeight:600}}>{scopeLabel(tier)}</li>
                    {ONE_TIME_FEATURES.map(({ key, label }) => {
                      const val = cfg[key as keyof typeof cfg]
                      const active = key==="fullAnswerJournal"||key==="addressedActions"||isTicked(val)
                      return (
                        <li
                          key={key}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "10px",
                            fontSize: "13px",
                            color: active
                              ? (isPremium ? "var(--bone)" : "var(--ink-2)")
                              : (isPremium ? "rgba(245,245,240,0.3)" : "var(--ink-3)"),
                          }}
                        >
                          <span
                            style={{
                              fontFamily: "var(--font-mono)",
                              fontSize: "12px",
                              fontWeight: 700,
                              color: active ? "var(--accent)" : "transparent",
                              width: "14px",
                              flexShrink: 0,
                            }}
                          >
                            {active ? "✓" : "—"}
                          </span>
                          {key==="hasPostAuditChat"?`Чат по отчёту · ${cfg.chatMessageLimit} вопросов на 30 дней`:key === "queryCount" ? `Вопросов: ${cfg.queryCount} · API-платформ: ${cfg.platforms.length}` : key==="hasCompetitorMatrix"&&tier==="BASIC"?"До трёх альтернатив из исходных ответов":label}
                        </li>
                      )
                    })}
                  </ul>

                  <Link
                    href={orderLink(tier)}
                    style={{
                      display: "block",
                      textAlign: "center",
                      padding: "11px 0",
                      borderRadius: "var(--radius-md)",
                      background: isPopular ? "var(--accent)" : isPremium ? "var(--bone-2)" : "var(--bone-2)",
                      color: isPopular ? "var(--accent-ink)" : isPremium ? "var(--ink)" : "var(--ink-2)",
                      border: `1px solid ${isPopular ? "var(--accent)" : isPremium ? "transparent" : "var(--rule)"}`,
                      fontSize: "13px",
                      fontWeight: 700,
                      textDecoration: "none",
                    }}
                  >
                    Начать →
                  </Link>
                </div>
              )
            })}
          </div>
        </div>

        {/* Comparison note */}
        <div
          className="rounded-lg px-5 py-4 mb-16"
          style={{ background: "var(--bone-2)", border: "1px solid var(--rule)" }}
        >
          <div className="flex items-start gap-3">
            <span style={{ fontSize: "20px", flexShrink: 0 }}>💡</span>
            <p style={{ fontSize: "13px", color: "var(--ink-2)", lineHeight: 1.6, margin: 0 }}>
              <strong style={{ color: "var(--ink)" }}>VisioBrand Про стоит {isByn ? "970 BYN/мес" : "29 990 ₽/мес"}</strong> — это {isByn ? "11 640 BYN" : "359 880 ₽"} в год за подписку.
              Аудит «Продвинутый» стоит {isByn ? BY_PRICES.ADVANCED+" BYN" : "27 900 ₽"}, отчёт можно скачать в PDF.
              Нужен мониторинг? Есть подписочные тарифы ниже.
            </p>
          </div>
        </div>

        {/* ── МОНИТОРИНГ (ПОДПИСКА) ── */}
        <div>
          <p
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "11px",
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              color: "var(--ink-3)",
              marginBottom: "16px",
            }}
          >
            Мониторинг (подписка)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {SUBSCRIPTION_TIERS.map((tier) => {
              const cfg = TIER_CONFIG[tier]
              return (
                <div
                  key={tier}
                  style={{
                    border: "1px solid var(--rule)",
                    borderRadius: "var(--radius-lg)",
                    background: "var(--bone)",
                    padding: "28px 24px",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <div style={{ marginBottom: "20px" }}>
                    <p
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "11px",
                        letterSpacing: "0.08em",
                        textTransform: "uppercase",
                        color: "var(--ink-3)",
                        marginBottom: "6px",
                      }}
                    >
                      {cfg.displayName}
                    </p>
                    <p
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "28px",
                        fontWeight: 700,
                        color: "var(--ink)",
                        margin: "0 0 4px",
                        lineHeight: 1,
                      }}
                    >
                      {isByn ? cfg.priceLabelByn : cfg.priceLabel}
                    </p>
                    <p style={{ fontSize: "12px", color: "var(--ink-3)" }}>
                      {isByn ? `Первый платёж ${3*BY_PRICES[tier]} BYN за 3 периода по 30 дней. Далее ${BY_PRICES[tier]} BYN каждые 30 дней. Автопродление можно отключить сразу.` : "Ежемесячное автопродление"}
                    </p>
                  </div>

                  <ul style={{ flex: 1, listStyle: "none", padding: 0, margin: "0 0 24px", display: "flex", flexDirection: "column", gap: "10px" }}>
                    <li>Чат по каждому отчёту · {cfg.chatMessageLimit} вопросов на 30 дней</li>
                    <li style={{fontSize:13,lineHeight:1.55,fontWeight:600}}>{scopeLabel(tier)}</li>
                    {SUB_FEATURES.map(({ key, label }) => {
                      const val = cfg[key as keyof typeof cfg]
                      const active = isTicked(val)
                      return (
                        <li
                          key={key}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "10px",
                            fontSize: "13px",
                            color: active ? "var(--ink-2)" : "var(--ink-3)",
                          }}
                        >
                          <span
                            style={{
                              fontFamily: "var(--font-mono)",
                              fontSize: "12px",
                              fontWeight: 700,
                              color: active ? "var(--accent)" : "transparent",
                              width: "14px",
                              flexShrink: 0,
                            }}
                          >
                            {active ? "✓" : "—"}
                          </span>
                          {key === "queryCount" ? `${cfg.queryCount} запросов/аудит` : label}
                        </li>
                      )
                    })}
                  </ul>

                  <Link
                    href={orderLink(tier)}
                    style={{
                      display: "block",
                      textAlign: "center",
                      padding: "11px 0",
                      borderRadius: "var(--radius-md)",
                      background: "var(--bone-2)",
                      color: "var(--ink-2)",
                      border: "1px solid var(--rule)",
                      fontSize: "13px",
                      fontWeight: 700,
                      textDecoration: "none",
                    }}
                  >
                    Подключить →
                  </Link>
                </div>
              )
            })}
          </div>
        </div>

        {/* FAQ / bottom CTA */}
        <div className="mt-20 text-center">
          <p style={{ fontSize: "14px", color: "var(--ink-3)", marginBottom: "16px" }}>
            Не знаете с чего начать? Проверьте домен бесплатно — за 10 секунд.
          </p>
          <Link
            href="/tools/domain-check"
            style={{
              display: "inline-block",
              padding: "12px 28px",
              background: "var(--accent)",
              color: "var(--accent-ink)",
              borderRadius: "var(--radius-md)",
              fontSize: "14px",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            Бесплатная проверка домена →
          </Link>
        </div>
      </div>
    </div>
  )
}
