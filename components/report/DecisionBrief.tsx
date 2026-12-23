import type { DecisionBrief as Brief } from "@/lib/report/decision-brief"
export function DecisionBrief({ brief }: { brief: Brief }) {
  return (
    <section className="mx-auto max-w-6xl px-6 py-5 space-y-4">
      <p className="text-sm font-semibold">{brief.label}</p>
      {brief.summary && (
        <section className="rounded-2xl bg-[#0F1115] text-[#FAFAF7] p-6 sm:p-9">
          <h2 className="text-2xl sm:text-3xl font-semibold">{brief.summary.headline}</h2>
          <p className="mt-3 max-w-3xl">{brief.summary.takeaway}</p>
          <dl className="my-6 grid gap-5 sm:grid-cols-3">
            {brief.summary.indicators.map((m, i) => (
              <div key={m.label} className="border-t border-white/25 pt-4">
                <dt className="text-sm">{m.label}</dt>
                <dd
                  className={i ? "text-3xl font-semibold my-2" : "text-3xl font-semibold my-2 text-[#C8F24A]"}
                >
                  {m.value}
                </dd>
                <dd className="text-sm text-stone-300">{m.caption}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-stone-300">{brief.summary.reading}</p>
          <p className="mt-4">
            <strong>Первый шаг. </strong>
            {brief.summary.steps[0].text}
          </p>
          <nav aria-label="Разделы аудита" className="flex flex-wrap gap-5 mt-5 text-[#C8F24A] underline">
            {["change", "work-1", "sources", "identity", "repeat"].map((id) => {
              const s = brief.sections.find((s) => s.id === id)
              return s ? (
                <a key={id} href={"#brief-" + id}>
                  {id === "work-1" ? "Первое задание" : s.title}
                </a>
              ) : null
            })}
          </nav>
        </section>
      )}
      {brief.sections.map(({ id, title, lines }) => (
        <article
          id={"brief-" + id}
          key={id}
          className={
            "scroll-mt-24 rounded-xl border p-5 space-y-2 break-words " +
            (id === "priority" ? "bg-lime-50 text-zinc-900 border-lime-300" : "border-[var(--rule)]")
          }
        >
          <h2 className="font-bold text-lg">{title}</h2>
          {lines.map((text, i) => (
            <p key={i} className="leading-relaxed">
              {id.startsWith("publication-") && text.startsWith("https://") ? (
                <a className="underline" href={text} target="_blank" rel="noopener noreferrer">
                  {text}
                </a>
              ) : (
                text
              )}
            </p>
          ))}
        </article>
      ))}
    </section>
  )
}
