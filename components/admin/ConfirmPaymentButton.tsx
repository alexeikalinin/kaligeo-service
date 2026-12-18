"use client"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { tariffMinor } from "@/lib/billing/prices"
import { money } from "@/lib/billing/owner-finance"
export function ConfirmPaymentButton({
  jobId,
  currentTier,
  market,
  quotedMinor,
}: {
  jobId: string
  currentTier: string
  market: string
  quotedMinor: number | null
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("")
  const amount = quotedMinor ?? tariffMinor(currentTier, market)
  if (currentTier.startsWith("MONITOR_")) return <span>Подписку подтверждает банк</span>
  if (!amount) return <span>Проверьте тариф</span>
  return (
    <details>
      <summary className="cursor-pointer underline">Подтвердить {money(amount, market)}</summary>
      <form
        className="space-y-2 py-2"
        onSubmit={async (e) => {
          e.preventDefault()
          const minor = Math.round(Number(new FormData(e.currentTarget).get("paid")) * 100)
          if (minor !== amount) return setError("Сумма отличается от заказа")
          setBusy(true)
          setError("")
          try {
            const res = await fetch(`/api/admin/jobs/${jobId}/confirm`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ minor }),
            })
            if (!res.ok) throw Error((await res.json()).error || "Проверьте статус оплаты")
            router.refresh()
          } catch (err) {
            setError(err instanceof Error ? err.message : "Проверьте статус заказа")
            setBusy(false)
          }
        }}
      >
        <label>
          Поступило по выписке, {market === "by" ? "BYN" : "RUB"}{" "}
          <input
            className="w-24 rounded border p-2"
            type="number"
            step="0.01"
            min="0.01"
            required
            name="paid"
          />
        </label>
        <button disabled={busy} className="rounded-lg bg-[#C8F24A] font-semibold p-2 disabled:opacity-50">
          {busy ? "Запуск…" : "Подтвердить и запустить"}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  )
}
