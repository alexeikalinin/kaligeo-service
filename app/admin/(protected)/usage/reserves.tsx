import { spendingSinceCheck } from "@/lib/provider-spending"
import { refreshDeepseek } from "@/lib/deepseek-balance"
import { cookies } from "next/headers"
import { revalidatePath } from "next/cache"
import { matchesAdminSession } from "@/lib/admin-auth"
import { TIER_CONFIG } from "@/lib/gates"
import { DASHBOARDS } from "@/lib/ai-clients/preflight"
import { prisma } from "@/lib/prisma"
import { providerStatus } from "@/lib/provider-status"
import { parseBalance } from "@/lib/provider-reserve"
async function save(platform: string, data: FormData) {
  "use server"
  if (
    !matchesAdminSession((await cookies()).get("admin_session")?.value) ||
    !TIER_CONFIG.ADVANCED.platforms.includes(platform)
  )
    throw Error("Нет доступа")
  const value = (key: string) => String(data.get(key) ?? "").trim()
  const balance = parseBalance(value("amount"), value("threshold"), value("currency"))
  await prisma.serviceInquiry.create({
    data: { kind: "provider-balance", payload: { platform, ...balance } },
  })
  revalidatePath("/admin/usage")
  revalidatePath("/admin")
}
async function sync(data: FormData) {
  "use server"
  if (!matchesAdminSession((await cookies()).get("admin_session")?.value)) throw Error("Нет доступа")
  const { threshold, currency } = parseBalance(
    "0",
    String(data.get("threshold")),
    String(data.get("currency")),
  )
  const ok = await refreshDeepseek(currency, threshold)
  const { redirect } = await import("next/navigation")
  redirect("/admin/usage?sync=" + (ok ? "ok" : "failed") + "#reserves")
}
export default async function Reserves({ syncResult }: { syncResult?: string } = {}) {
  const rows = await providerStatus()
  const amounts = await spendingSinceCheck(rows)
  const low = rows.filter(
    (r) =>
      amounts.get(r.platform)?.estimate?.low ||
      r.balance?.available === false ||
      (r.balance && r.balance.amount <= r.balance.threshold) ||
      ["payment", "quota"].includes(r.probe?.reason ?? ""),
  )
  const waiting = await prisma.auditJob.count({
    where: {
      errorMessage: { startsWith: "Ожидаем пополнения" },
      status: { in: ["PENDING", "GENERATING_QUERIES", "EXECUTING_QUERIES"] },
    },
  })
  return (
    <section id="reserves" className="my-6 rounded-xl border p-5 space-y-3">
      <h2 className="font-bold text-xl">Остатки у провайдеров</h2>
      <p className="text-sm">
        Сверьте сумму в кабинете и задайте минимальный запас. Через 24 часа потребуется обновление. Успешный
        ответ API не подтверждает сумму. Время минское.
      </p>
      <p className="text-sm">
        Уведомления по расписанию требуют PROVIDER_RESERVE_ALERTS=true у обработчика. Для DeepSeek можно
        включить ежечасную сверку через API. Ручная запись отключит её.
      </p>
      {syncResult && (
        <p role="status">
          {syncResult === "ok"
            ? "Баланс DeepSeek обновлён"
            : "Не удалось получить баланс DeepSeek. Проверьте валюту и ключ. Предыдущий остаток сохранён."}
        </p>
      )}
      <p className="font-semibold">
        Платформ — {rows.length} · Риск нехватки — {low.length} · Без сверки —{" "}
        {rows.filter((r) => !r.at).length} · Ожидают пополнения — {waiting}
      </p>
      <p className="text-sm">
        Расчёт в USD учитывает только вызовы KaliGEO. Для запросов без цены вычитаем резерв. Внешние траты и
        новые платежи в расчёт не входят. Для Алисы и YandexGPT учитываем общий расход. Старше 30 дней
        показываем только расходы за 30 дней.
      </p>
      {rows.map(({ platform, balance, at, probe, warnings }) => {
        const amount = amounts.get(platform)!
        return (
          <details id={"reserve-" + platform} key={platform} className="border-t py-3">
            <summary className="cursor-pointer">
              <strong>{platform}</strong> ·{" "}
              {amount.estimate ? (
                <b className={amount.estimate.low ? "text-red-700" : ""}>
                  Оценка остатка {amount.estimate.remaining.toFixed(2)} USD
                  {amount.estimate.low ? " · пополнить" : ""}
                </b>
              ) : (
                "Оценка недоступна"
              )}{" "}
              · {balance?.source === "api" ? "API" : balance ? "вручную" : "нет сверки"} ·{" "}
              {balance
                ? balance.amount +
                  " " +
                  balance.currency +
                  " · порог " +
                  balance.threshold +
                  " · " +
                  at?.toLocaleString("ru-RU", { timeZone: "Europe/Minsk" })
                : "—"}
              <span className={warnings.length ? "text-amber-800" : "text-green-800"}>
                {" "}
                · {warnings.join(" · ") || "Выше порога при сверке"}
              </span>
            </summary>
            <p className="my-3 text-sm">
              {amount.current ? "После сверки" : "За 30 дней"} · вызовов {amount.count} · расход ≈{" "}
              {amount.spent.toFixed(3)} USD · резерв без точной цены {amount.hold.toFixed(3)} USD
            </p>
            <p className="my-3 text-sm">
              API ·{" "}
              {probe
                ? new Date(probe.checkedAt).toLocaleString("ru-RU", { timeZone: "Europe/Minsk" }) +
                  " · " +
                  probe.message
                : "Нет данных"}{" "}
              ·{" "}
              <a className="underline" href={DASHBOARDS[platform]} target="_blank" rel="noreferrer">
                Кабинет провайдера ↗
              </a>
            </p>
            {platform === "DEEPSEEK" && (
              <form action={sync} className="flex items-center flex-wrap gap-3 mb-4">
                <label>
                  Порог{" "}
                  <input
                    name="threshold"
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    defaultValue={balance?.threshold}
                    className="border rounded p-2 w-24"
                  />
                </label>
                <select aria-label="Валюта DeepSeek" name="currency" defaultValue={balance?.currency}>
                  <option>USD</option>
                  <option>CNY</option>
                </select>
                <button className="underline">Обновить из API и включить автосверку</button>
              </form>
            )}
            <form action={save.bind(null, platform)} className="flex flex-wrap gap-3 items-end">
              <label>
                Остаток
                <input
                  className="block border p-2 w-32"
                  type="number"
                  step="0.01"
                  min="0"
                  max="9999999999"
                  required
                  name="amount"
                />
              </label>
              <label>
                Валюта
                <select
                  name="currency"
                  defaultValue={balance?.currency ?? "USD"}
                  className="block border p-2"
                >
                  {["USD", "RUB", "BYN", "EUR", "CNY"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Порог
                <input
                  className="block border p-2 w-32"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="9999999999"
                  required
                  name="threshold"
                  defaultValue={balance?.threshold}
                />
              </label>
              <button className="rounded-lg bg-[#C8F24A] font-semibold p-2">Записать сверку</button>
            </form>
          </details>
        )
      })}
    </section>
  )
}
