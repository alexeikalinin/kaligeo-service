import type { DecisionBrief as Brief } from "@/lib/report/decision-brief"
export function DecisionBrief({ brief }: { brief: Brief }) {
  return (
    <section className="mx-auto max-w-6xl px-6 py-5 space-y-4">
      <p className="text-sm font-semibold">{brief.label}</p>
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
                <a className="underline" href={text} target="_blank" rel="noopener noreferrer">{text}</a>
              ) : text}
            </p>
          ))}
        </article>
      ))}
    </section>
  )
}
