"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"

export function SubscriptionCancelButton({id}:{id:string}) {
  const router = useRouter()
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [confirming, setConfirming] = useState(false)

  if (!confirming) {
    return (
      <div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button
        onClick={() => setConfirming(true)}
        style={{
          fontSize: "13px",
          color: "var(--ink-3)",
          background: "none",
          border: "none",
          textDecoration: "underline",
          textUnderlineOffset: "2px",
          cursor: "pointer",
          padding: 0,
        }}
      >
        Отключить автопродление
      </button>
      </div>
    )
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
      <span style={{ fontSize: "13px", color: "var(--ink-2)" }}>
        Отключить продление? Оплаченные проверки будут выполнены по графику.
      </span>
      <button
        disabled={loading}
        onClick={async () => {
          setLoading(true)
          try {
            setError("")
            const response = await fetch("/api/client/subscription/cancel?id="+encodeURIComponent(id), { method: "POST" })
            if (!response.ok) throw new Error("Не удалось отменить подписку. Попробуйте ещё раз.")
            router.refresh()
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Ошибка соединения")
          } finally {
            setLoading(false)
            setConfirming(false)
          }
        }}
        style={{
          fontSize: "13px",
          fontWeight: 700,
          color: "#fff",
          background: "#DC2626",
          border: "none",
          borderRadius: "6px",
          padding: "6px 14px",
          cursor: loading ? "default" : "pointer",
          opacity: loading ? 0.6 : 1,
        }}
      >
        {loading ? "Отменяем…" : "Да, отменить"}
      </button>
      <button
        onClick={() => setConfirming(false)}
        style={{ fontSize: "13px", color: "var(--ink-3)", background: "none", border: "none", cursor: "pointer" }}
      >
        Передумал
      </button>
    </div>
  )
}
