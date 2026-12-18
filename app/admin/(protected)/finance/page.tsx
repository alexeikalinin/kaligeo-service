import { prisma } from "@/lib/prisma"
import Link from "next/link"
import { financeData } from "./data"
import { money, totals, type Reconciliation } from "@/lib/billing/owner-finance"
import { saveCosts, setRate } from "./actions"
import { TIER_CONFIG } from "@/lib/gates"

export default async function Finance({
  searchParams,
}: {
  searchParams: Promise<{ market?: string; job?: string; subscription?: string; month?: string }>
}) {
  const params = await searchParams
  const jobMarket = params.job
    ? (await prisma.auditJob.findUnique({ where: { id: params.job }, select: { market: true } }))?.market
    : null
  const market = (jobMarket ?? params.market) === "ru" ? "ru" : "by"
  const currency = market === "by" ? "BYN" : "RUB"
  const fmt = (n: number | null) => money(n, market)
  const current = new Date(Date.now() + 10800000).toISOString().slice(0, 7)
  const month = /^20\d\d-(0[1-9]|1[0-2])$/.test(params.month ?? "") ? params.month! : current
  const [year, num] = month.split("-").map(Number)
  const from = new Date(Date.UTC(year, num - 1, 1, -3)),
    to = new Date(Date.UTC(year, num, 1, -3))
  const { rows, summary, subs, fx, rateAt } = await financeData(market, {
    from,
    to,
    job: params.job,
    subscription: params.subscription,
  })
  const url = "/admin/finance?market=" + market
  const field = "block mt-1 rounded-lg border bg-white p-2 w-full"
  const entries = [
    ["received", "Поступило"],
    ["refund", "Возвраты"],
    ["ai", "Все затраты на ИИ"],
    ["fees", "Эквайринг"],
    ["other", "Прочие расходы"],
    ["fx", "Курс за 1 USD"],
  ] as const
  const segment = (items: typeof rows) => totals(items.map((x) => x.calc))
  const dates = (d: Date | null | undefined) =>
    d?.toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" }) ?? "—"
  return (
    <div className="space-y-6">
      <Link href={"/admin?market=" + market}>← Дашборд</Link>
      <h1 className="text-3xl font-semibold">
        {params.subscription
          ? "Подписка · все периоды"
          : params.job
            ? "Экономика заказа"
            : "Финансы за месяц"}
      </h1>
      <form className="flex flex-wrap gap-3 items-end">
        <label>
          Рынок
          <select name="market" className={field} defaultValue={market}>
            <option value="by">Беларусь · BYN</option>
            <option value="ru">Россия · RUB</option>
          </select>
        </label>
        <label>
          Месяц оплаты
          <input className={field} type="month" name="month" defaultValue={month} />
        </label>
        <button className="bg-black text-white rounded-lg px-4 py-2">Показать месяц</button>
      </form>
      <div className="grid gap-3 md:grid-cols-4">
        {[
          ["Поступления за вычетом возвратов", fmt(summary.revenue)],
          ["Себестоимость", fmt(summary.cost)],
          ["Прибыль по прямым затратам", fmt(summary.profit)],
          ["Маржа", summary.margin === null ? "—" : summary.margin + "%"],
        ].map(([label, value]) => (
          <div key={label} className="bg-white rounded-xl border p-4">
            <div className="text-sm">{label}</div>
            <strong className="text-xl tabular-nums">{value}</strong>
          </div>
        ))}
      </div>
      <p className="text-sm">
        Заказов — {rows.length}. Без полного расчёта — {summary.missing}. Требуют сверки —{" "}
        {summary.unverified}. Прибыль равна поступлениям за вычетом возвратов, ИИ, эквайринга и внесённых
        расходов. До сверки это оценка. Налоги и общие расходы учитываются только при ручном внесении. Период
        определяется датой оплаты по Минску.
      </p>
      <details className="rounded-xl border p-4" open={!fx}>
        <summary className="cursor-pointer">
          Курс для оценки расходов ·{" "}
          {fx ? fx + " " + currency + " за USD от " + dates(rateAt) : "не установлен"}
        </summary>
        <form action={setRate.bind(null, market)} className="flex flex-wrap gap-3 items-end mt-3">
          <label>
            {currency} за 1 USD
            <input
              className={field}
              name="fx"
              type="number"
              step="0.000001"
              min="0.000001"
              max="99999"
              required
              defaultValue={fx}
            />
          </label>
          <button className="rounded-lg bg-[#C8F24A] p-2">Обновить курс</button>
        </form>
        <p className="text-sm mt-2">
          Применяется ко всем оценкам этого рынка без собственного курса. Для закрытого периода укажите
          фактические расходы в валюте заказа.
        </p>
      </details>
      {!params.job && !params.subscription && (
        <section>
          <h2 className="font-semibold text-xl mb-2">По тарифам</h2>
          {Object.entries(TIER_CONFIG).map(([tier, c]) => {
            const set = rows.filter((o) => o.tier === tier)
            if (!set.length) return null
            const v = segment(set)
            return (
              <div className="py-2 border-b grid sm:grid-cols-3 gap-1" key={tier}>
                <strong>
                  {c.displayName} · {set.length}
                </strong>
                <span>Поступило {fmt(v.revenue)}</span>
                <span>Прибыль {fmt(v.profit)}</span>
              </div>
            )
          })}
        </section>
      )}
      {!!subs.size && (
        <section>
          <h2 className="font-semibold text-xl mb-2">Подписки · {subs.size}</h2>
          {[...subs].map(([id, list]) => {
            const s = segment(list),
              sub = list[0].subscription
            return (
              <Link
                key={id}
                href={url + "&subscription=" + encodeURIComponent(id)}
                className="block rounded-xl border p-4 mb-2 bg-white"
              >
                <strong>
                  {list[0].companyName} · {TIER_CONFIG[list[0].tier]?.displayName ?? list[0].tier} ↗
                </strong>
                <p>
                  Периодов в выборке — {list.length} · Поступило {fmt(s.revenue)} · Затраты {fmt(s.cost)} ·
                  Прибыль {fmt(s.profit)}
                </p>
                <p className="text-sm">
                  {sub?.status === "ACTIVE"
                    ? "Следующий платёж " + dates(sub.nextChargeAt)
                    : sub?.status === "CANCELED"
                      ? "Отменена"
                      : "Проверить оплату"}{" "}
                  · Открыть все периоды
                </p>
              </Link>
            )
          })}
        </section>
      )}
      <section>
        <h2 className="font-semibold text-xl mb-3">Заказы и продления</h2>
        {!rows.length && <p>По выбранным условиям заказов нет.</p>}
        {rows.map((o) => {
          const c = o.calc,
            saved = (o.ownerCosts ?? {}) as Reconciliation
          return (
            <details key={o.id} open={!!params.job} className="border rounded-xl bg-white mb-3 p-4">
              <summary className="cursor-pointer">
                <strong>
                  {o.companyName} · {TIER_CONFIG[o.tier]?.displayName ?? o.tier}
                </strong>{" "}
                ·{" "}
                {o.source === "renewal" || o.source === "renewal-pending"
                  ? "Продление"
                  : o.subscriptionId
                    ? "Подписка"
                    : "Разовый аудит"}{" "}
                · {dates(o.paidAt)} ·{" "}
                {c.reconciled ? "Сверено" : c.profit === null ? "Нужны данные" : "Оценка"}
                <span className="mt-2 grid sm:grid-cols-3 text-sm tabular-nums">
                  <span>Поступило {fmt(c.revenue)}</span>
                  <span>Затраты {fmt(c.cost)}</span>
                  <strong>Прибыль {fmt(c.profit)}</strong>
                </span>
              </summary>
              <div className="text-sm mt-4 space-y-3">
                <Link href={"/admin/jobs/" + o.id} className="underline">
                  Заказ {o.id} →
                </Link>
                <p>
                  Вызовов ИИ — {c.usage.calls}. Оценено на {c.usage.known.toFixed(4)} USD. Без цены —{" "}
                  {c.usage.unknown}. Резерв по ним — {c.usage.reserve.toFixed(2)} USD. Лимит —{" "}
                  {o.aiBudgetUsd ?? "не задан"}.
                </p>
                <p>В том числе AI-консультант · {c.usage.chat.calls} вызовов модели · {c.usage.chat.known.toFixed(5)} USD по известным ценам · без цены {c.usage.chat.unknown}. Ответы по готовым метрикам не требуют вызова модели.</p>
                {c.scenario !== null && (
                  <p>
                    Если вызовы без цены обойдутся в сумму резерва, останется {fmt(c.scenario)}. Это сценарий,
                    не фактическая прибыль.
                  </p>
                )}
                {!!c.usage.calls && (
                  <details>
                    <summary className="cursor-pointer">Расходы по провайдерам</summary>
                    {c.usage.providers.map(([provider, value]) => (
                      <div key={provider} className="grid sm:grid-cols-3 gap-1 border-b py-1">
                        <strong>{provider}</strong>
                        <span>
                          Вызовов {value.calls} · без цены {value.unknown}
                        </span>
                        <span>Известная часть {value.known.toFixed(4)} USD</span>
                      </div>
                    ))}
                  </details>
                )}
                <p>
                  Зафиксировано при оформлении — {fmt(o.quotedMinor)}. Текущий тариф — {fmt(c.tariff)}.
                  Уточнения ниже меняют только управленческий учёт. Они не проводят платежи или возвраты.
                </p>
                <form action={saveCosts.bind(null, o.id)} className="grid sm:grid-cols-3 gap-3 items-end">
                  {entries.map(([key, label]) => (
                    <label key={key}>
                      {label} · {currency}
                      <input
                        name={key}
                        type="number"
                        className={field}
                        min={key === "fx" ? 0.000001 : 0}
                        max={key === "fx" ? 99999 : 99999999}
                        step={key === "fx" ? "0.000001" : "0.01"}
                        defaultValue={saved[key] === undefined ? "" : saved[key]! / (key === "fx" ? 1 : 100)}
                        disabled={key === "received" && !o.paidAt}
                        placeholder={
                          key === "fx"
                            ? String(fx ?? "")
                            : key === "received" && o.quotedMinor != null
                              ? String(o.quotedMinor / 100)
                              : ""
                        }
                      />
                    </label>
                  ))}
                  <button className="rounded-lg bg-[#C8F24A] p-3 font-semibold">Сохранить сверку</button>
                </form>
                <p>
                  Для сверки заполните все статьи расходов и возврат, включая нулевые. Сумма за ИИ заменяет
                  оценку по вызовам. Пустое поле снимает ручное уточнение.
                </p>
              </div>
            </details>
          )
        })}
      </section>
    </div>
  )
}
