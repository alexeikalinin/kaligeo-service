"use client"
import { useState } from "react"
import type { Draft } from "@/lib/search/editor"
export type Saved = { draft: Draft; skipped: string[] }
export default function Editor({
  job,
  page,
  saved,
  plan,
}: {
  job: string
  page: string
  saved?: Saved
  plan?: (d: Draft) => void
}) {
  const [result, setResult] = useState(saved),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("")
  const d = result?.draft
  const input = "w-full border border-stone-300 rounded-lg bg-white p-2 text-base"
  const button = "rounded-xl bg-stone-900 text-white px-4 py-2 text-sm disabled:opacity-50"
  return (
    <section
      id="editor"
      className="space-y-4 rounded-2xl bg-stone-50 p-5 border border-stone-200 break-words"
    >
      <h2 className="text-xl font-bold">Разбор страницы и готовый текст</h2>
      <p>
        Выберите страницу сайта. Для сравнения добавьте до двух ссылок на страницы конкурентов, которые
        отвечают на тот же вопрос.
      </p>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const f = new FormData(e.currentTarget)
          setBusy(true)
          setNotice("")
          try {
            const res = await fetch("/api/client/editor", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                job,
                input: { operation: "analyse", url: f.get("page"), peers: f.getAll("peer").filter(Boolean) },
              }),
            })
            const data = await res.json()
            if (!res.ok) setNotice(data.error || "Не удалось выполнить анализ.")
            else {
              setResult(data)
              setNotice("Разбор сохранён. Проверьте текст перед публикацией.")
            }
          } catch {
            setNotice("Проверьте соединение и обновите страницу.")
          } finally {
            setBusy(false)
          }
        }}
      >
        <label className="block">
          Ваша страница
          <input className={input} key={page} name="page" type="url" required defaultValue={page} />
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1].map((i) => (
            <label key={i}>
              Конкурент {i + 1}
              <input
                type="url"
                className={input}
                name="peer"
                placeholder="https://…"
                defaultValue={saved?.draft.peers[i]?.url}
              />
            </label>
          ))}
        </div>
        <p className="text-sm">
          Claude получит фрагменты публичных страниц. Поисковая статистика остаётся в KaliGEO. До 5 запусков
          за сутки. Сохраняется последний разбор сайта.
        </p>
        <button disabled={busy} className={button}>
          {busy ? "Сопоставляем страницы…" : "Проанализировать страницу"}
        </button>
      </form>
      <p role="status">{notice}</p>
      {d && (
        <article className="space-y-3">
          <p className="text-sm">
            Последний разбор · {d.at.slice(0, 10)} ·{" "}
            <a className="underline" href={d.url} target="_blank" rel="noreferrer">
              {d.url}
            </a>
          </p>
          <h3 className="font-bold">{d.intent}</h3>
          <p>{d.strength}</p>
          <blockquote className="border-l-2 pl-3 text-sm">{d.quote}</blockquote>
          <p>
            <strong>Приоритетная правка. </strong>
            {d.gap}
          </p>
          {d.peers.map((p) => (
            <div key={p.url} className="rounded-xl border bg-white p-4 space-y-2">
              <a target="_blank" rel="noreferrer" className="underline" href={p.url}>
                {new URL(p.url).hostname}
              </a>
              <p>{p.difference}</p>
              <blockquote className="border-l-2 pl-3 text-sm">{p.quote}</blockquote>
            </div>
          ))}
          {result?.skipped.map((u) => (
            <p key={u}>Не удалось прочитать {u}. Страница исключена из сравнения.</p>
          ))}
          <p>
            <b>Куда добавить. </b>
            {d.placement}
          </p>
          <div className="rounded-xl bg-white border border-stone-300 p-4 space-y-3">
            <h3 className="font-bold">{d.heading}</h3>
            <p>{d.copy}</p>
            <p>{d.faq}</p>
          </div>
          {d.evidence && (
            <details>
              <summary className="cursor-pointer">На какой фрагмент опирается текст</summary>
              <blockquote className="border-l-2 pl-3 mt-2">{d.evidence}</blockquote>
            </details>
          )}
          <p>{d.metric}</p>
          <div className="flex flex-wrap gap-3">
            <button
              className={button}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText([d.heading, d.copy, d.faq].join("\n\n"))
                  setNotice("Текст скопирован.")
                } catch {
                  setNotice("Выделите текст и скопируйте вручную.")
                }
              }}
            >
              Скопировать текст
            </button>
            {plan && (
              <button className={button} onClick={() => plan(d)}>
                Перенести в план
              </button>
            )}
          </div>
          <p className="text-sm">
            Сравнение основано на фрагментах открытого HTML. Проверьте факты и условия предложения. Публикация
            на вашем сайте остаётся за вами.
          </p>
        </article>
      )}
    </section>
  )
}
