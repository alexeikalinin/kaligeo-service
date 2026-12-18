"use client"
import { useState } from "react"
export default function Confirm({ jobId, amount }: { jobId: string; amount: number }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  return (
    <form
      className="mt-6 grid gap-5"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        setBusy(true)
        setError("")
        try {
          const res = await fetch("/api/payment/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jobId, locale: "by", initialMinor: amount }),
          })
          const data = await res.json()
          if (!res.ok || !data.formUrl) {
            setError(data.error || "Оплата недоступна")
            setBusy(false)
            return
          }
          window.location.assign(data.formUrl)
        } catch {
          setError("Проверьте соединение и статус заказа в кабинете.")
          setBusy(false)
        }
      }}
    >
      <label>
        <input type="checkbox" required /> Подтверждаю первый платёж {amount / 100} BYN и условия продления.
      </label>
      <button disabled={busy} className="rounded-xl bg-black p-3 text-white">
        {busy ? "Открываем банк…" : "Перейти к оплате " + amount / 100 + " BYN"}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}
