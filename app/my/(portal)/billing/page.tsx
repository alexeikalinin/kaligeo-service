import {scopeLabel} from "@/lib/report/editorial"
import { Metadata } from "next"
import { redirect } from "next/navigation"
import { headers } from "next/headers"
import { getClientSession } from "@/lib/client-session"
import { prisma } from "@/lib/prisma"
import { TIER_CONFIG, type Tier } from "@/lib/gates"
import { getMarketConfig, marketFromHost } from "@/lib/market"
import { SubscriptionCancelButton } from "./SubscriptionCancelButton"

export const metadata: Metadata = {
  title: "Тариф и оплата — KaliGEO",
}

const TIER_LABELS: Record<string, string> = {
  BASIC: "Базовый",
  STANDARD: "Стандарт",
  ADVANCED: "Продвинутый",
  MONITOR_START: "Мониторинг Старт",
  MONITOR_PRO: "Мониторинг Про",
  MONITOR_AGENT: "Мониторинг Агент",
}

function formatDate(d: Date | null) {
  if (!d) return "—"
  return new Date(d).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
}

export default async function BillingPage() {
  const clientId = await getClientSession()
  if (!clientId) redirect("/my/login")

  const host = (await headers()).get("host")
  const market = marketFromHost(host)
  const { fromEmail } = getMarketConfig(market)

  const paidJobs = await prisma.auditJob.findMany({
    where: { clientId, market, paidAt: { not: null } },
    select: {
      id: true,
      tier: true,
      companyName: true,
      paidAt: true,quotedMinor:true,
      completedAt: true,
      alfaBankOrderId: true,
      status: true,
      source: true,
    },
    orderBy: { paidAt: "desc" },
  })

  const latestPaid = paidJobs[0]
  const isTrial = latestPaid?.source === "trial"
  const currentTier = latestPaid?.tier as Tier | undefined
  const tierConfig = currentTier ? TIER_CONFIG[currentTier] : null

  const subscription = await prisma.subscription.findFirst({
    where: { clientId, market, status: { in: ["ACTIVE", "PAST_DUE", "PENDING_FIRST_PAYMENT", "CANCELED"] } },
    orderBy: { createdAt: "desc" },
  })

  const SUBSCRIPTION_STATUS_LABELS: Record<string, { label: string; color: string }> = {
    ACTIVE: { label: "АКТИВНА", color: "#16A34A" },
    PAST_DUE: { label: "ПРОСРОЧЕНА ОПЛАТА", color: "#DC2626" },
    PENDING_FIRST_PAYMENT: { label: "ОЖИДАЕТ ПРИВЯЗКИ КАРТЫ", color: "#D97706" },
    CANCELED: { label: "ОТМЕНЕНА", color: "var(--ink-3)" },
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "32px" }}>
      {/* Header */}
      <div>
        <p style={{ margin: 0, fontSize: "11px", color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
          — Личный кабинет
        </p>
        <h1
          style={{
            fontFamily: "var(--font-serif)",
            fontSize: "clamp(22px, 4vw, 30px)",
            fontWeight: 400,
            margin: "4px 0 0",
            color: "var(--ink)",
          }}
        >
          Тариф и оплата
        </h1>
      </div>

      {/* Current plan */}
      <section>
        <SectionTitle>Текущий тариф</SectionTitle>
        {tierConfig ? (
          <div
            style={{
              background: "var(--bone-2)",
              border: "1px solid var(--rule)",
              borderRadius: "var(--radius-lg)",
              padding: "24px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "24px",
              flexWrap: "wrap",
            }}
          >
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
                <span
                  style={{
                    fontFamily: "var(--font-serif)",
                    fontSize: "22px",
                    fontWeight: 400,
                    color: "var(--ink)",
                  }}
                >
                  {TIER_LABELS[currentTier!] ?? currentTier}
                </span>
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: "10px",
                    background: tierConfig.isSubscription ? "var(--accent)" : "var(--bone)",
                    color: tierConfig.isSubscription ? "var(--accent-ink)" : "var(--ink-3)",
                    border: tierConfig.isSubscription ? "none" : "1px solid var(--rule)",
                    borderRadius: "3px",
                    padding: "2px 8px",
                    fontWeight: 700,
                  }}
                >
                  {isTrial ? "ПРОБНЫЙ" : tierConfig.isSubscription ? "ПОДПИСКА" : "РАЗОВЫЙ"}
                </span>
              </div>
              <div style={{ fontSize: "13px", color: "var(--ink-3)", display: "flex", flexDirection: "column", gap: "3px" }}>
                <span>{tierConfig.platforms.length} платформ · {tierConfig.queryCount} запросов</span>
                {!isTrial && currentTier && <span>{scopeLabel(currentTier)}</span>}
                {latestPaid && !isTrial && <span>Последняя оплата: {formatDate(latestPaid.paidAt)}</span>}
                {isTrial && <span>Бесплатный пробный аудит</span>}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "8px" }}>
              <span
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "28px",
                  fontWeight: 700,
                  color: "var(--ink)",
                }}
              >
                {isTrial ? "Бесплатно" : market === "by" ? tierConfig.priceLabelByn : tierConfig.priceLabel}
              </span>
              <a
                href="/pricing"
                style={{
                  fontSize: "13px",
                  color: "var(--ink-3)",
                  textDecoration: "none",
                  borderBottom: "1px solid var(--rule)",
                }}
              >
                Изменить тариф →
              </a>
            </div>
          </div>
        ) : (
          <div
            style={{
              background: "var(--bone-2)",
              border: "1px dashed var(--rule)",
              borderRadius: "var(--radius-lg)",
              padding: "32px 24px",
              textAlign: "center",
            }}
          >
            <p style={{ fontFamily: "var(--font-serif)", fontSize: "18px", fontWeight: 400, margin: "0 0 8px", color: "var(--ink)" }}>
              Нет активного тарифа
            </p>
            <p style={{ fontSize: "13px", color: "var(--ink-3)", margin: "0 0 20px" }}>
              Выберите тариф чтобы запустить первый аудит.
            </p>
            <a
              href="/pricing"
              style={{
                display: "inline-block",
                background: "var(--accent)",
                color: "var(--accent-ink)",
                borderRadius: "var(--radius-md)",
                padding: "10px 20px",
                fontSize: "14px",
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              Выбрать тариф →
            </a>
          </div>
        )}
      </section>

      {/* Subscription (MONITOR_*) status */}
      {subscription && (
        <section>
          <SectionTitle>Автосписание</SectionTitle>
          <div
            style={{
              background: "var(--bone-2)",
              border: "1px solid var(--rule)",
              borderRadius: "var(--radius-lg)",
              padding: "20px 24px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <span
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "10px",
                  fontWeight: 700,
                  letterSpacing: "0.05em",
                  color: SUBSCRIPTION_STATUS_LABELS[subscription.status]?.color ?? "var(--ink-3)",
                }}
              >
                ● {SUBSCRIPTION_STATUS_LABELS[subscription.status]?.label ?? subscription.status}
              </span>
              <span style={{ fontSize: "13px", color: "var(--ink-3)" }}>
                {TIER_LABELS[subscription.tier] ?? subscription.tier} · {subscription.provider === "alfabank" ? "Альфа-Банк" : "ЮKassa"}
              </span>
            </div>

            {subscription.status === "ACTIVE" && subscription.nextChargeAt && (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-2)" }}>
                {subscription.prepaidRemaining>0?`Ещё оплачено отчётов — ${subscription.prepaidRemaining}. Следующий аудит без списания — `:"Следующее списание — "}<strong>{formatDate(subscription.nextChargeAt)}</strong>
              </p>
            )}
            {subscription.status === "PENDING_FIRST_PAYMENT" && (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-2)" }}>
                Способ оплаты ещё не привязан — автосписание начнётся после подтверждения от банка.
              </p>
            )}
            {subscription.status === "PAST_DUE" && (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-2)" }}>
                Не удалось списать оплату. Свяжитесь с поддержкой, чтобы обновить способ оплаты — иначе подписка будет отменена автоматически.
              </p>
            )}
            {subscription.status === "CANCELED" && subscription.canceledAt && (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-2)" }}>
                Отменена {formatDate(subscription.canceledAt)}.
              </p>
            )}

            {(subscription.status === "ACTIVE" || subscription.status === "PAST_DUE") && (
              <div style={{ paddingTop: "4px" }}>
                {subscription.renewalDisabled ? "Автопродление отключено. Оплаченные проверки сохраняются." : <SubscriptionCancelButton id={subscription.id} />}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Payment history */}
      {paidJobs.length > 0 && (
        <section>
          <SectionTitle>История платежей</SectionTitle>
          <div style={{ borderRadius: "var(--radius-lg)", border: "1px solid var(--rule)", overflow: "hidden" }}>
            {/* Table header */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 130px 120px 100px",
                padding: "10px 20px",
                background: "var(--bone-2)",
                borderBottom: "1px solid var(--rule)",
                gap: "12px",
              }}
            >
              {["Аудит", "Тариф", "Сумма", "Дата"].map((h) => (
                <span
                  key={h}
                  style={{ fontFamily: "var(--font-mono)", fontSize: "10px", letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--ink-3)" }}
                >
                  {h}
                </span>
              ))}
            </div>
            {paidJobs.map((job) => {

              return (
                <div
                  key={job.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 130px 120px 100px",
                    padding: "14px 20px",
                    borderTop: "1px solid var(--rule)",
                    gap: "12px",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "14px", fontWeight: 500, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {job.companyName}
                    </div>
                    {job.alfaBankOrderId && (
                      <div style={{ fontFamily: "var(--font-mono)", fontSize: "11px", color: "var(--ink-3)", marginTop: "2px" }}>
                        #{job.alfaBankOrderId.slice(0, 12)}…
                      </div>
                    )}
                  </div>
                  <span
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: "11px",
                      background: "var(--bone)",
                      border: "1px solid var(--rule)",
                      borderRadius: "var(--radius-sm)",
                      padding: "2px 8px",
                      color: "var(--ink-3)",
                      whiteSpace: "nowrap",
                      width: "fit-content",
                    }}
                  >
                    {TIER_LABELS[job.tier] ?? job.tier}
                  </span>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>
                    {job.source === "trial" ? "Бесплатно" : job.quotedMinor==null?"См. чек":(job.quotedMinor/100).toLocaleString("ru-RU")+(market==="by"?" BYN":" ₽")}
                  </span>
                  <span style={{ fontSize: "13px", color: "var(--ink-3)", whiteSpace: "nowrap" }}>
                    {formatDate(job.paidAt)}
                  </span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* CTA */}
      <section>
        <SectionTitle>Следующий аудит</SectionTitle>
        <div
          style={{
            background: "var(--bone-2)",
            border: "1px solid var(--rule)",
            borderRadius: "var(--radius-lg)",
            padding: "20px 24px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
            flexWrap: "wrap",
          }}
        >
          <p style={{ fontSize: "14px", color: "var(--ink-2)", margin: 0 }}>
            Период повторного аудита выбирается по задаче. Динамику оценивают только по независимым сопоставимым замерам.
          </p>
          <a
            href="/pricing"
            style={{
              display: "inline-block",
              background: "var(--accent)",
              color: "var(--accent-ink)",
              borderRadius: "var(--radius-md)",
              padding: "11px 22px",
              fontSize: "14px",
              fontWeight: 700,
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            Заказать аудит →
          </a>
        </div>
      </section>

      {/* B2B invoice block */}
      <section>
        <SectionTitle>Счёт для юр. лица</SectionTitle>
        <div
          style={{
            border: "1px solid var(--rule)",
            borderRadius: "var(--radius-lg)",
            padding: "20px 24px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <p style={{ fontSize: "14px", color: "var(--ink-2)", margin: 0 }}>
            Работаем с юридическими лицами РФ и РБ. Выставляем счёт на оплату, предоставляем закрывающие документы (акт, счёт-фактура).
          </p>
          <div style={{ fontSize: "13px", color: "var(--ink-3)", display: "flex", flexDirection: "column", gap: "4px" }}>
            <span>Email: <a href={`mailto:${fromEmail}`} style={{ color: "var(--ink)", textDecoration: "none", borderBottom: "1px solid var(--rule)" }}>{fromEmail}</a></span>
            <span>Укажите: название компании, ИНН, нужный тариф — пришлём счёт в течение 1 рабочего дня.</span>
          </div>
        </div>
      </section>
    </div>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 style={{ fontFamily: "var(--font-mono)", fontSize: "11px", letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--ink-3)", margin: "0 0 12px" }}>
      — {children}
    </h2>
  )
}
