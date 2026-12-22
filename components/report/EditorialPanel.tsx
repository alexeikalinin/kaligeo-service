import { evidenceLines } from "@/lib/report/peer-evidence"
import { type Editorial, itemsOf, summaryOf, priorityOf } from "@/lib/report/editorial"
export function EditorialPanel({
  item,
  job,
  onPlan,
}: {
  item?: Editorial
  job?: string
  onPlan?: (row: Editorial) => void
}) {
  if (!item) return null
  return (
    <>
      {item.plan && (
        <div className="mx-auto max-w-6xl rounded-2xl bg-stone-900 text-white p-6">
          <h2 className="font-semibold">{summaryOf(item)}</h2>
          <p className="mt-2 text-sm">
            Сроки от даты отчёта. В конце периода повторите контрольные вопросы и сверьте журнал внедрения.
          </p>
          {itemsOf(item).map(
            (row, i) =>
              row.draft && (
                <a key={i} className="block mt-3 underline" href={"#editorial-" + i}>
                  {row.timing} · {row.draft.heading}
                </a>
              ),
          )}
        </div>
      )}
      {itemsOf(item).map((row, i) => (
        <div id={"editorial-" + i} key={i}>
          <Card item={row} job={job} index={i} />
          {row.draft && onPlan && (
            <button
              type="button"
              className="mb-6 rounded-xl bg-stone-900 px-4 py-3 text-white"
              id={"audit-copy-" + i}
              onClick={() => onPlan(row)}
            >
              В план · {row.timing || "Текст аудита"}
            </button>
          )}
        </div>
      ))}
    </>
  )
}
function Card({ item, job, index }: { item: Editorial; job?: string; index: number }) {
  const d = item.draft
  return (
    <section className="mx-auto my-6 max-w-6xl rounded-2xl border border-stone-200 bg-stone-50 p-6 space-y-4 text-stone-900 break-words">
      <h2 className="text-xl font-semibold">Что изменить на странице</h2>
      {item.timing && (
        <p>
          <b>{priorityOf(item)}</b>
          <br />
          {item.reason}
        </p>
      )}
      {item.focus && (
        <p>
          <b>Что обнаружили. </b>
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
          {d.comparison && (
            <div className="rounded-xl border-l-4 border-amber-500 bg-white p-4 space-y-3">
              <strong>Что покупатель мог заметить · {d.comparison.signal.name}</strong>
              {evidenceLines(d.comparison).map((text,i)=><p key={i}>{text}</p>)}
              <p>Ваш фрагмент · «{d.comparison.ownQuote}»</p>
              {d.comparison.quote && d.comparison.signal.url
                ? <p><a className="underline" href={d.comparison.signal.url} target="_blank" rel="noreferrer">Страница альтернативы</a> · «{d.comparison.quote}»</p>
                : <p>Подтверждения на странице альтернативы нет в выборке.</p>}
              <small>Упоминание не доказывает рекомендацию или причину выбора.</small>
            </div>
          )}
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
          <p><b>Что сделать. </b>{d.placement}</p>
          <article className="space-y-3 rounded-xl bg-white p-5">
            <p className="text-sm">Текст для публикации · проверьте факты перед размещением</p>
            <h3 className="font-bold">{d.heading}</h3>
            <p>{d.copy}</p>
            <p>{d.faq}</p>
          </article>
          <p><b>Как проверить результат. </b>{d.metric}</p>
        </>
      )}
      {item.note && <p className="text-sm">{item.note}</p>}
      {job && (
        <a
          className="inline-block rounded-xl bg-stone-900 text-white px-4 py-2"
          href={"/my/search?job=" + encodeURIComponent(job) + "#audit-copy-" + index}
        >
          Открыть в журнале внедрения →
        </a>
      )}
    </section>
  )
}
