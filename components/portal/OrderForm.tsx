"use client"

import { firstPayment } from "@/lib/billing/prices"
import { useRef, useState } from "react"
import Link from "next/link"
import type { Tier } from "@/lib/gates"
import type { Market } from "@/lib/market"

export default function OrderForm({ tier, market, initialCompany, initialWebsite, initialNiche }: {
  tier: Tier; market: Market; initialCompany: string; initialWebsite: string; initialNiche: string
}) {
  const offer=firstPayment(tier,market)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [jobId, setJobId] = useState<string | null>(null)
  const submitting = useRef(false)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError("")
    try {
      let currentJobId = jobId
      if (!currentJobId) {
        const response = await fetch("/api/audit/submit", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tier, clientEmail: data.get("email"), companyName: data.get("company"),
            websiteUrl: data.get("website"), niche: data.get("niche"), source: "app-order",
            commercialPriorities: [0,1,2].flatMap(i=>{
              const topic=String(data.get("topic"+i)??"").trim()
              const margin=data.get("margin"+i)
              return topic?[{topic,importance:Number(data.get("importance"+i)),...(margin?{margin:Number(margin)}:{})}]:[]
            }) }),
        })
        const result = await response.json()
        if (!response.ok || !result.jobId) throw new Error("Не удалось создать заказ. Проверьте поля и попробуйте ещё раз.")
        currentJobId = result.jobId
        setJobId(currentJobId)
      }
      const response = await fetch("/api/payment/create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: currentJobId, locale: market, initialMinor:offer?.amount }),
      })
      const payment = await response.json()
      if (!response.ok || !payment.formUrl) throw new Error(payment.errorMessage || payment.error || "Не удалось открыть оплату.")
      window.location.assign(payment.formUrl)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Ошибка соединения. Попробуйте ещё раз.")
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset disabled={busy || !!jobId} className="space-y-4 disabled:opacity-60">
        {[
          { name: "email", label: "Email для получения отчёта", type: "email", value: "", max: 254 },
          { name: "company", label: "Бренд / название компании", type: "text", value: initialCompany, max: 100 },
          { name: "website", label: "Сайт (https://…)", type: "url", value: initialWebsite, max: 2000 },
          { name: "niche", label: "Чем занимается компания", type: "text", value: initialNiche, max: 200 },
        ].map(field => (
          <label key={field.name} className="block text-sm">
            {field.label}
            <input name={field.name} type={field.type} defaultValue={field.value} required maxLength={field.max}
              className="block w-full border rounded-lg px-3 py-2 mt-1" style={{ borderColor: "var(--rule)", background: "var(--bone)" }} />
          </label>
        ))}
        {(tier==="ADVANCED"||tier==="MONITOR_AGENT")&&<details className="text-sm space-y-3">
          <summary className="cursor-pointer font-semibold">Приоритеты бизнеса · необязательно</summary>
          <p>Укажите до трёх товаров или услуг. Оцените важность и относительную маржинальность от 1 до 5. Точные суммы не нужны. Оценки будут видны в отчёте.</p>
          {[0,1,2].map(i=><div key={i} className="grid gap-2 sm:grid-cols-3">
            <label>Направление {i+1}<input name={"topic"+i} maxLength={70} className="block border p-2 w-full" /></label>
            <label>Важность<select name={"importance"+i} defaultValue="3" className="block border p-2 w-full">{[1,2,3,4,5].map(v=><option key={v}>{v}</option>)}</select></label>
            <label>Маржинальность<select name={"margin"+i} className="block border p-2 w-full"><option value="">Не указана</option>{[1,2,3,4,5].map(v=><option key={v}>{v}</option>)}</select></label>
          </div>)}
        </details>}
        {offer?.periods===3&&<label className="flex gap-2 text-sm"><input type="checkbox" required/><span>Подтверждаю первый платёж {offer.amount/100} BYN за 3 периода по 30 дней. С 91-го дня — {offer.unit/100} BYN каждые 30 дней. Автопродление можно отключить в кабинете в любой момент. Оплаченные отчёты сохранятся.</span></label>}
        <label className="flex gap-2 text-sm">
          <input type="checkbox" required />
          <span>Принимаю <Link href="/legal/offer" target="_blank">оферту</Link> и <Link href="/legal/privacy" target="_blank">условия обработки персональных данных</Link>.</span>
        </label>
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={busy} className="px-5 py-3 rounded-lg font-semibold disabled:opacity-60"
        style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
        {busy ? "Открываем оплату…" : "Перейти к оплате →"}
      </button>
      <p className="text-xs">Аудит начнётся после подтверждения оплаты. Отчёт придёт на указанный email.</p>
    </form>
  )
}
