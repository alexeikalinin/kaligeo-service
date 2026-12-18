"use client"
import { useEffect, useRef, useState } from "react"
import { useFormStatus } from "react-dom"
export function ReleaseControls({ id, revision }: { id: string; revision: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [changed, setChanged] = useState(false),
    [verified, setVerified] = useState(false)
  const { pending } = useFormStatus()
  useEffect(() => {
    const form = ref.current?.closest("form")
    function edit(e: Event) {
      if ((e.target as HTMLInputElement).name !== "verified") {
        setChanged(true)
        setVerified(false)
      }
    }
    form?.addEventListener("input", edit)
    return () => form?.removeEventListener("input", edit)
  }, [])
  const ready = revision > 0 && !changed
  return (
    <div ref={ref} className="sticky bottom-1 space-y-3 rounded-xl bg-white p-4 shadow-lg">
      <p className="text-sm" role="status">
        {pending
          ? "Сохраняем решение…"
          : ready
            ? "Версия " + revision + " сохранена. Проверьте оба формата перед отправкой."
            : "Сохраните черновик, чтобы открыть предпросмотр. Клиент ничего не получит."}
      </p>
      <button
        disabled={pending}
        className={ready ? "underline text-sm" : "rounded-lg bg-[#C8F24A] font-bold p-3"}
      >
        Сохранить черновик
      </button>
      {ready && (
        <>
          {" "}
          <a target="_blank" className="underline" href={"/report/" + id + "?preview=1"}>
            Открыть веб-отчёт
          </a>{" "}
          ·{" "}
          <a target="_blank" className="underline" href={"/api/report/" + id + "/download-pdf?preview=1"}>
            Проверить PDF
          </a>
          <label className="block">
            <input
              type="checkbox"
              name="verified"
              checked={verified}
              onChange={(e) => setVerified(e.target.checked)}
            />{" "}
            Сверил выводы с ответами, проверил конкурентов, рекомендации и адрес клиента
          </label>
          <button
            disabled={!verified || pending}
            name="intent"
            value="release"
            className="bg-[#C8F24A] disabled:bg-gray-200 disabled:text-gray-500 font-bold p-3 rounded-lg"
          >
            Утвердить отчёт и отправить клиенту
          </button>
        </>
      )}
    </div>
  )
}
