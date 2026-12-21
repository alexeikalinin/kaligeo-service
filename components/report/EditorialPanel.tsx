import type { Editorial } from "@/lib/report/editorial"
export function EditorialPanel({ item, job }: { item?: Editorial; job?: string }) {
  if (!item) return null
  const d = item.draft
  return (
    <section className="mx-auto my-6 max-w-6xl rounded-2xl border border-stone-200 bg-stone-50 p-6 space-y-4 text-stone-900 break-words">
      <h2 className="text-xl font-semibold">Что изменить на странице</h2>
      {item.focus && (
        <p>
          <b>Контрольный вопрос аудита. </b>
          {item.focus.evidence}
        </p>
      )}
      {item.check && (
        <div className="border-l-4 border-emerald-700 pl-4">
          <b>Повторная проверка{item.previous ? " · " + item.previous : ""}</b>
          <p>{item.check}</p>
        </div>
      )}
      {d && (
        <>
          <a className="underline" href={d.url} rel="noreferrer" target="_blank">
            {d.url}
          </a>
          <p>
            <b>Задача посетителя. </b>
            {d.intent}
          </p>
          <p>{d.strength}</p>
          <p>
            <b>Что стоит уточнить. </b>
            {d.gap}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {d.peers.map((p) => (
              <article key={p.url} className="rounded-xl border bg-white p-4 space-y-2">
                <a className="underline" target="_blank" rel="noreferrer" href={p.url}>
                  {new URL(p.url).hostname}
                </a>
                <p>{p.difference}</p>
                <blockquote className="text-sm border-l-2 pl-3">{p.quote}</blockquote>
              </article>
            ))}
          </div>
          <p>{d.placement}</p>
          <article className="space-y-3 rounded-xl bg-white p-5">
            <p className="text-sm">Текст для публикации · проверьте факты перед размещением</p>
            <h3 className="font-bold">{d.heading}</h3>
            <p>{d.copy}</p>
            <p>{d.faq}</p>
          </article>
          <p>{d.metric}</p>
        </>
      )}
      {item.note && <p className="text-sm">{item.note}</p>}
      {job && (
        <a
          className="inline-block rounded-xl bg-stone-900 text-white px-4 py-2"
          href={"/my/search?job=" + encodeURIComponent(job) + "#audit-copy"}
        >
          Открыть в журнале внедрения →
        </a>
      )}
    </section>
  )
}
