"use client"
import { useEffect, useRef, useState } from "react"
type Turn = { id: string; question: string; answer: string; createdAt: string }
type Chat = {
  owner: boolean
  history: Turn[]
  expired: boolean
  expiresAt: string | null
  remaining: number
  canChat: boolean
  chatMessageLimit: number
  tier: string
}
const date = (v: string) =>
  new Date(v).toLocaleString("ru-RU", { timeZone: "Europe/Minsk", dateStyle: "short", timeStyle: "short" })
export function ReportChatPanel({
  jobId,
  token,
  companyName,
}: {
  jobId: string
  token: string
  companyName: string
}) {
  const url = "/api/report/" + jobId + "/chat"
  const [open, setOpen] = useState(false),
    [chat, setChat] = useState<Chat | null>(null),
    [question, setQuestion] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("")
  const end = useRef<HTMLDivElement>(null),
    lock = useRef(false),
    retry = useRef({ id: "", question: "" })
  async function refresh() {
    try {
      const r = await fetch(url, { headers: { "x-report-token": token }, cache: "no-store" })
      if (!r.ok) throw Error()
      setChat(await r.json())
    } catch {
      setError("Не удалось загрузить диалог. Откройте отчёт заново.")
    }
  }
  useEffect(() => {
    if (token) void refresh()
    if (location.hash === "#consultant") setOpen(true)
  }, [token, url])
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "nearest" })
  }, [open, chat, busy])
  async function send(text: string) {
    text = text.trim()
    if (lock.current || !text || !chat?.canChat) return
    lock.current = true
    setBusy(true)
    setError("")
    setQuestion(text)
    if (retry.current.question !== text) retry.current = { id: crypto.randomUUID(), question: text }
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...retry.current }),
      })
      const data = await r.json()
      if (!r.ok) {
        setError(data.error || "Обновите диалог")
        await refresh()
        return
      }
      setChat({
        ...chat,
        ...data,
        history: [...chat.history.filter((t) => t.id !== data.turn.id), data.turn],
      })
      retry.current = { id: "", question: "" }
      setQuestion("")
    } catch {
      setError("Связь прервалась. Проверьте историю перед повтором.")
      await refresh()
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  if (!token) return null
  if (!open)
    return (
      <button
        className="fixed bottom-5 right-5 z-50 bg-[#101314] text-white py-3 px-5 rounded-2xl shadow-lg text-sm"
        onClick={() => {
          setOpen(true)
          void refresh()
        }}
      >
        Спросить AI{" "}
        {chat && (chat.expired ? "· История" : "· " + chat.remaining + "/" + chat.chatMessageLimit)}
      </button>
    )
  return (
    <aside
      aria-label="Консультант по отчёту"
      className="fixed bottom-0 right-0 sm:bottom-5 sm:right-5 z-50 w-full sm:max-w-[440px] bg-[#FAFAF7] text-[#141616] border rounded-2xl shadow-2xl flex flex-col text-sm h-[min(80dvh,670px)]"
    >
      <header className="flex items-start gap-3 justify-between p-4 border-b">
        <div>
          <strong>AI-консультант · {companyName}</strong>
          {chat && (
            <p className="text-xs mt-1">
              {chat.expired ? "Чат завершён" : `Осталось ${chat.remaining} из ${chat.chatMessageLimit}`} · 30
              дней {chat.expiresAt && "до " + date(chat.expiresAt) + " (Минск)"}
            </p>
          )}
        </div>
        <button aria-label="Закрыть чат" className="text-xl px-2" onClick={() => setOpen(false)}>
          ×
        </button>
      </header>
      <div className="flex-1 overflow-y-auto p-4 space-y-4 break-words" aria-live="polite">
        {chat && (
          <p className="text-xs text-stone-600">
            {chat.owner
              ? "История доступна в вашем кабинете."
              : "История привязана к этому браузеру. Для доступа с других устройств войдите в кабинет перед началом диалога."}{" "}
            Лимит общий для отчёта. Не указывайте персональные данные и пароли.
          </p>
        )}
        {chat?.history.map((t) => (
          <div key={t.id} className="space-y-3">
            <p className="ml-8 rounded-xl bg-[#E4F6AF] p-3 whitespace-pre-wrap">{t.question}</p>
            <p className="whitespace-pre-wrap">{t.answer}</p>
            <time className="text-xs text-stone-500">{date(t.createdAt)}</time>
          </div>
        ))}
        {busy && <p>Готовлю ответ…</p>}
        {error && <p role="alert">{error}</p>}
        {chat?.canChat && !busy && (
          <div className="flex flex-wrap gap-2">
            {[
              "Сколько спонтанных упоминаний без подсказки бренда?",
              "Что улучшить в этом месяце?",
              ...(chat.owner && chat.tier.startsWith("MONITOR_")
                ? ["Как изменилась видимость за последние полгода?"]
                : []),
            ].map((q) => (
              <button
                type="button"
                className="text-left border rounded-xl p-2 text-xs"
                key={q}
                onClick={() => setQuestion(q)}
              >
                {q}
              </button>
            ))}
          </div>
        )}
        <div ref={end} />
      </div>
      {chat && !chat.canChat ? (
        <p className="p-4 border-t">
          {chat.expired ? "30 дней истекли." : "Лимит вопросов исчерпан."} История остаётся доступной.
        </p>
      ) : (
        <form
          className="p-3 border-t flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void send(question)
          }}
        >
          <textarea
            aria-label="Вопрос по отчёту"
            className="w-full p-2 border rounded-xl"
            maxLength={1600}
            disabled={busy || !chat}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Задайте вопрос по отчёту…"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send(question)
              }
            }}
          />
          <button
            className="p-3 rounded-xl bg-[#141616] text-white disabled:opacity-40"
            disabled={busy || !chat || !question.trim()}
          >
            Спросить
          </button>
        </form>
      )}
    </aside>
  )
}
