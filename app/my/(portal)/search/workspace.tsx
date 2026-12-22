"use client"
import {EditorialPanel} from "@/components/report/EditorialPanel"
import {editorialAction,type Editorial} from "@/lib/report/editorial"
import Editor, { type Saved } from "./editor"
import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import type { ImplementationJournal, ImplementationTask } from "@/lib/implementation/journal"
import { opportunities, type Provider, type Snapshot } from "@/lib/search/stats"
const messages: Record<string, string> = {
  permission: "Источник отклонил запрос. Проверьте права на сайт и доступ приложения к API.",
  ok: "Статистика обновлена.",
  imported: "Выгрузка загружена.",
  removed: "Подключение и сохранённая статистика удалены. Записи в журнале сохранены.",
  setup: "Автоматическое подключение пока недоступно. Используйте CSV.",
  property: "В аккаунте не найден подтверждённый сайт с этим адресом. Проверьте протокол и поддомен.",
  denied: "Доступ не предоставлен. Вы можете загрузить CSV.",
  expired: "Подключите аккаунт повторно.",
  failed: "Не удалось получить данные. Проверьте доступ и повторите подключение.",
  csv: "Проверьте период и колонки CSV. Нужны уникальные запросы, показы и клики за 28 дней.",
  connected: "Сначала отключите автоматическую синхронизацию.",
}
type Source = { provider: Provider; ready: boolean; property?: string; synced?: string; stats?: Snapshot }
type Journal = { job: string; date?: string; journal: ImplementationJournal }
const names = { google: "Google Search Console", yandex: "Яндекс Вебмастер" }
const btn =
  "inline-block rounded-xl px-4 py-2 bg-[#17201e] text-white text-sm cursor-pointer disabled:opacity-50"
const box = "rounded-2xl border border-stone-300 bg-white p-5 space-y-3 break-words"
const input = "w-full border rounded-lg p-2 text-base"
const labels = { planned: "В плане", in_progress: "В работе", implemented: "Внедрено" }
function outcome(t: ImplementationTask, sources: Source[]) {
  if (!t.implementedAt) return ""
  const base = t.baseline
  if (!base) return "Сверьте дату внедрения со следующим полным аудитом на той же панели вопросов."
  const stats = sources.find((x) => x.provider === t.source)?.stats
  if (
    !stats ||
    !!stats.manual !== base.manual ||
    Date.parse(stats.start) <= Date.parse(t.implementedAt) ||
    stats.start <= base.end ||
    Date.parse(stats.end) - Date.parse(stats.start) !== Date.parse(base.end) - Date.parse(base.start)
  )
    return "Ждём полного периода после внедрения из того же источника."
  const r = stats.rows.find((x) => x.query === t.title)
  return r
    ? `Показы ${base.impressions} → ${r.impressions}, клики ${base.clicks} → ${r.clicks}. Изменение само по себе не доказывает эффект правки.`
    : "Запрос отсутствует в текущей выборке. Данных для сравнения нет."
}
export default function Workspace({
  job,
  url,
  sites,
  sources,
  status,
  journals,
  outcomes,
  editorial,saved,
  progress,
}: {
  job: string
  url: string
  sites: { id: string; websiteUrl: string }[]
  sources: Source[]
  status?: string
  journals: Journal[]
  outcomes: Record<string, string | null>
  editorial?: Editorial
  saved?: Saved
  progress: {
    query: string
    total: number
    expected: number
    evidence: string
    task: string
    check: string
  } | null
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(messages[status || ""] || "")
  const active = journals.find((x) => x.job === job)
  const [chosen, choose] = useState<{ url: string; source: Provider; title: string }>()
  const [page, setPage] = useState(saved?.draft.url || url)
  const defaults = {
    phrase: "",
    page: url,
    title: progress?.query.slice(0, 600) || "",
    action: progress ? progress.task + "\n\nКак проверить — " + progress.check : "",
    source:
      progress && progress.total === progress.expected && progress.query.length <= 600 ? "audit" : "manual",
  }
  const [draft, setDraft] = useState<typeof defaults & {due?:string}>(defaults)
  const synced = useRef(new Set<string>())
  const endpoint = (p: Provider, a: string) => "/api/client/search/" + p + "/" + a
  useEffect(() => {
    for (const s of sources) {
      if (
        !s.ready ||
        s.stats?.manual ||
        !s.synced ||
        Date.now() - Date.parse(s.synced) < 86400000 ||
        synced.current.has(job + s.provider)
      )
        continue
      synced.current.add(job + s.provider)
      const data = new FormData()
      data.set("job", job)
      fetch(endpoint(s.provider, "refresh"), { method: "POST", body: data })
        .then((r) => {
          if (new URL(r.url).searchParams.get("status") === "ok") router.refresh()
          else setNotice("Не удалось обновить данные. Показан последний сохранённый период.")
        })
        .catch(() => setNotice("Ошибка обновления. Повторите вручную."))
    }
  }, [job, sources, router])
  async function send(record: Journal, body: object) {
    if (busy) return
    setBusy(true)
    setNotice("")
    try {
      const siteMode = record.job.startsWith("site:")
      const payload = { ...body, revision: record.journal.revision }
      const res = await fetch(
        siteMode ? "/api/client/editor" : "/api/report/" + record.job + "/implementation",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(siteMode ? { job: record.job, input: payload } : payload),
        },
      )
      const result = await res.json()
      setNotice(res.ok ? "Журнал обновлён." : result.error || "Ошибка сохранения")
      if (res.ok || res.status === 409) router.refresh()
    } catch {
      setNotice("Проверьте соединение и повторите попытку.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-6 text-stone-900">
      <a href="/my/dashboard" className="underline">
        ← Мой мониторинг
      </a>
      <h1 className="text-3xl font-bold mt-4">Поиск и журнал внедрения</h1>
      <p>
        {url}{" "}
        {active
          ? active.date
            ? "· Отчёт " + active.date
            : "· Журнал сайта"
          : "· Для журнала подключите подтверждённый сайт."}
      </p>
      {sites.length > 1 && (
        <select
          aria-label="Сайт"
          value={sites.find((x) => x.websiteUrl === url)?.id}
          onChange={(e) => location.assign("/my/search?job=" + e.target.value)}
        >
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.websiteUrl}
            </option>
          ))}
        </select>
      )}
      <p>
        {sources.some((s) => s.ready)
          ? "KaliGEO только читает данные. Подберём сайт автоматически. Данные обновляются при входе в этот раздел раз в сутки."
          : "Загрузите файл с запросами из поисковой системы."}{" "}
        Показы и клики в поиске помогают выбрать страницу для правки. Упоминания в ИИ измеряются отдельно.
      </p>
      {notice && (
        <p role="status" className="sticky top-3 z-10 rounded-xl bg-amber-100 p-3 break-words">
          {notice}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {sources.map(({ provider: p, stats: s, ready, synced, property }) => (
          <section className={box} key={p}>
            <h2 className="text-xl font-semibold">{names[p]}</h2>
            {s && (
              <>
                <p>
                  {s.manual ? "Загружено из CSV" : "Подключено"} · {property}
                </p>
                <p className="text-sm">
                  {s.start} — {s.end} · Обновлено{" "}
                  {synced && new Date(synced).toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" })}
                </p>
                {s.totals && (
                  <p className="font-semibold">
                    Всего по сайту · показы {s.totals.impressions} · клики {s.totals.clicks}
                  </p>
                )}
                <p className="text-xs">
                  До 100 запросов. Это выборка, её сумма может отличаться от общего трафика сайта. Сначала
                  показываем потери кликов и запросы без переходов с базой от 30 показов. Это ориентир для
                  проверки, а не доказательство причины. Отсутствие запроса не считается нулём.
                </p>
                {!s.rows.length && (
                  <p>
                    Источник не вернул запросы за период. Это не означает нулевой трафик. Сверьте адрес, даты
                    и наличие данных в отчёте поисковой системы. Пока нет базы, ориентируйтесь на вопросы из
                    аудита.
                  </p>
                )}
                {opportunities(s)
                  .slice(0, 5)
                  .map((r) => (
                    <details key={r.query} className="border-t pt-2">
                      <summary className="cursor-pointer font-medium">
                        {r.focus} · {r.query}
                        <span className="block text-sm font-normal">
                          Показы {r.impressions} · Клики {r.clicks} · CTR {r.ctr === null ? "—" : r.ctr + "%"}{" "}
                          ·{" "}
                          {r.delta === null
                            ? "Нет базы сравнения"
                            : "Изменение кликов " + (r.delta > 0 ? "+" : "") + r.delta}
                        </span>
                      </summary>
                      {r.old && (
                        <p className="text-sm">
                          Ранее за {s.previous?.start} — {s.previous?.end} · {r.old.impressions} показов,{" "}
                          {r.old.clicks} кликов · CTR{" "}
                          {r.old.impressions
                            ? ((100 * r.old.clicks) / r.old.impressions).toFixed(1) + "%"
                            : "—"}
                        </p>
                      )}
                      {r.page && (
                        <p className="text-sm">
                          Страница с наибольшим числом показов в выборке ·{" "}
                          <a className="underline" href={r.page} rel="noreferrer" target="_blank">
                            {r.page}
                          </a>
                        </p>
                      )}
                      {r.old?.page && r.page && r.old.page !== r.page && (
                        <p className="text-sm">Ранее · {r.old.page}</p>
                      )}
                      {r.position && (
                        <p className="text-sm">
                          Средняя позиция запроса · {r.old?.position ? r.old.position + " → " : ""}
                          {r.position}
                        </p>
                      )}
                      <p className="my-2">{r.action}</p>
                      {r.review && (
                        <div className="rounded-lg bg-stone-100 text-stone-900 p-3 text-sm break-words">
                          <b>Проверка HTML · {r.review.at.slice(0, 10)}</b>
                          <p>{r.review.proof}</p>
                          <p>{r.review.hash ? r.review.change : r.review.advice}</p>
                        </div>
                      )}
                      {r.page && active && (
                        <button
                          className="underline mr-4"
                          onClick={() => {
                            setPage(r.page!)
                            choose({ url: r.page!, source: p, title: r.query })
                            document.getElementById("editor")?.scrollIntoView()
                          }}
                        >
                          Разобрать страницу
                        </button>
                      )}
                      {active && (
                        <button
                          className={btn}
                          onClick={() => {
                            setDraft({
                              phrase: "",
                              page: r.page || url,
                              title: r.query,
                              action: r.action,
                              source: p,
                            })
                            location.hash = "plan"
                            document.getElementById("plan")?.scrollIntoView()
                          }}
                        >
                          В план
                        </button>
                      )}
                    </details>
                  ))}
              </>
            )}
            {ready && (!s || !s.manual) && (
              <div className="space-y-3">
                {p === "google" && (
                  <p>Выберите аккаунт с доступом к сайту. После аудита можно также загрузить CSV.</p>
                )}
                {p === "yandex" && (
                  <p>
                    Яндекс включает добавление сайтов в разрешение на просмотр статуса индексации. KaliGEO не
                    добавляет и не меняет сайты. Подтвердите доступ и вставьте код Яндекса в течение 10 минут.
                  </p>
                )}
                <form
                  action={endpoint(p, "start")}
                  method="post"
                  target={p === "yandex" ? "_blank" : "_self"}
                >
                  <input type="hidden" name="job" value={job} />
                  <button className={btn}>{s ? "Подключить заново" : "Подключить " + names[p]}</button>
                </form>
                {p === "yandex" && (
                  <form action={endpoint(p, "code")} method="post" className="flex flex-wrap gap-2">
                    <input type="hidden" name="job" value={job} />
                    <input
                      className={input}
                      name="code"
                      aria-label="Код Яндекса"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="Код Яндекса"
                      required
                      maxLength={128}
                      autoComplete="off"
                    />
                    <button className={btn}>Подтвердить код</button>
                  </form>
                )}
              </div>
            )}
            {!ready && !s && !job.startsWith("site:") && (
              <p className="text-sm">Пока доступна загрузка выгрузки без подключения аккаунта.</p>
            )}
            {s && (
              <div className="flex gap-4 text-sm">
                {(s.manual ? ["remove"] : ["refresh", "remove"]).map((a) => (
                  <form
                    key={a}
                    action={endpoint(p, a)}
                    method="post"
                    onSubmit={(e) => {
                      if (
                        a === "remove" &&
                        !confirm("Удалить подключение и сохранённые показатели? Записи журнала сохранятся.")
                      )
                        e.preventDefault()
                    }}
                  >
                    <input type="hidden" name="job" value={job} />
                    <button className="underline">{a === "refresh" ? "Обновить" : "Удалить данные"}</button>
                  </form>
                ))}
              </div>
            )}
            {!job.startsWith("site:") && (!s || s.manual) && (
              <details>
                <summary className="cursor-pointer underline">Загрузить CSV</summary>
                <form
                  method="post"
                  action={endpoint(p, "import")}
                  encType="multipart/form-data"
                  className="space-y-3 mt-3"
                >
                  <p className="text-sm">
                    Выгрузите запросы за 28 дней для {new URL(url).hostname}. Нужны колонки «Запрос»,
                    «Показы», «Клики» в UTF-8. Для сравнения загрузите сначала предыдущие 28 дней, затем
                    следующие.
                  </p>
                  <input type="hidden" name="job" value={job} />
                  <input className="w-full" type="file" required name="file" accept=".csv,.tsv" />
                  <label>
                    Последний день периода
                    <input name="end" type="date" className={input} required />
                  </label>
                  <button className={btn}>Загрузить</button>
                </form>
              </details>
            )}
          </section>
        ))}
      </div>
      {editorial&&<div id="audit-copy">
        <EditorialPanel item={editorial} onPlan={active?(row)=>{
          const d=row.draft!
          setDraft({page:d.url,title:row.focus?.query||d.heading,source:row.focus?"audit":"manual",action:editorialAction(d),phrase:d.copy.slice(0,100).trim(),due:row.due})
          document.getElementById("plan")?.scrollIntoView()
        }:undefined}/>
      </div>}
      {active && (
        <Editor
          job={job}
          page={page}
          saved={saved}
          plan={(d) => {
            const candidates = sources.flatMap((s) =>
              s.stats
                ? opportunities(s.stats)
                    .filter((x) => x.page === d.url)
                    .map((x) => ({ source: s.provider, title: x.query }))
                : [],
            )
            const match = chosen?.url === d.url ? chosen : candidates.length === 1 ? candidates[0] : undefined
            setDraft({
              page: d.url,
              title: match?.title || d.heading,
              source: match?.source || "manual",
              action: editorialAction(d),
              phrase: d.copy.slice(0, 100).trim(),
            })
            document.getElementById("plan")?.scrollIntoView()
          }}
        />
      )}
      {active && (
        <form
          id="plan"
          className={box}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            void send(active, {
              operation: "plan",
              title: draft.title,
              source: draft.source,
              action: draft.action,
              phrase: String(f.get("phrase") || "").trim() || undefined,
              url: f.get("url"),
              owner: f.get("owner"),
              dueAt: f.get("due") ? new Date(String(f.get("due")) + "T12:00Z").toISOString() : null,
            })
          }}
        >
          <h2 className="font-bold text-xl">Что внедрить</h2>
          {progress && draft.source === "audit" && draft.title === progress.query && (
            <>
              <p><strong>Что обнаружили · </strong>{progress.evidence}</p>
              <p><strong>Что сделать · </strong>{progress.task}</p>
              <p><strong>Как проверить · </strong>{progress.check}</p>
            </>
          )}
          {progress && (
              <button type="button" className="underline" onClick={() => setDraft(defaults)}>
                Подставить рекомендацию аудита
              </button>
          )}
          <label className="block">
            Вопрос или задача
            <input
              className={input}
              required
              maxLength={600}
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value, source: "manual" })}
            />
          </label>
          <label className="block">
            Действие
            <textarea
              className={input}
              rows={4}
              required
              maxLength={3200}
              value={draft.action}
              onChange={(e) => setDraft({ ...draft, action: e.target.value })}
            />
          </label>
          <label className="block">
            Страница сайта
            <input
              className={input}
              name="url"
              required
              type="url"
              key={draft.page}
              defaultValue={draft.page}
            />
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <label>
              Фраза для проверки (по желанию)
              <input
                name="phrase"
                key={draft.title + draft.phrase}
                defaultValue={draft.phrase}
                className={input}
                minLength={4}
                maxLength={160}
                placeholder="Фрагмент нового текста"
              />
              <small>
                Сравним публичный HTML при создании и выполнении задачи. Для точной проверки укажите новую
                фразу без личных данных.
              </small>
            </label>
            <label>
              Ответственный
              <input name="owner" className={input} required defaultValue="Я" />
            </label>
            <label>
              Срок при необходимости
              <input type="date" name="due" key={draft.title+draft.page} defaultValue={draft.due||""} className={input} />
            </label>
          </div>
          <button disabled={busy} className={btn}>
            Добавить в журнал
          </button>
        </form>
      )}
      <h2 className="font-bold text-xl">Журнал внедрения</h2>
      {active && !journals.some((r) => r.journal.tasks.length) && (
        <p>Пока нет задач. Добавьте рекомендацию из отчёта или из поискового запроса.</p>
      )}
      {journals.flatMap((r) =>
        r.journal.tasks.map((t) => (
          <article key={t.id} className={box}>
            <p className="text-sm">
              {labels[t.status]} · {t.owner} · {r.date ? "Отчёт " + r.date : "Журнал сайта"}{" "}
              {t.dueAt && " · Срок " + t.dueAt.slice(0, 10)}
            </p>
            <h3 className="font-semibold">{t.title}</h3>
            <p className="whitespace-pre-line">{t.action}</p>
            <p>{t.url}</p>
            {t.content && (
              <div className="text-sm space-y-2 break-words">
                <p>
                  Исходный HTML · {t.content.before.at.slice(0, 10)} ·{" "}
                  {t.content.before.unavailable ||
                    t.content.before.h1 ||
                    t.content.before.title ||
                    "Снимок сохранён"}
                </p>
                <p>
                  Что проверяем ·{" "}
                  {t.content.phrase ||
                    (t.content.check
                      ? {
                          title: "title",
                          h1: "H1",
                          intro: "развёрнутый абзац",
                          price: "сумма с валютой",
                          example: "признак примера",
                          comparison: "таблица",
                          phrase: "фраза",
                        }[t.content.check]
                      : "изменение текста и заголовков")}
                </p>
                {t.content.after && (
                  <p>
                    Проверено {t.content.after.at.slice(0, 10)} · {t.content.after.unavailable}{" "}
                    {t.content.summary}
                  </p>
                )}
                {t.content && (
                  <button
                    className={btn}
                    disabled={busy}
                    onClick={() => void send(r, { operation: "recheck", taskId: t.id })}
                  >
                    Проверить страницу ещё раз
                  </button>
                )}
              </div>
            )}
            {t.baseline && (
              <p>
                До внедрения · {t.baseline.start} — {t.baseline.end} · {t.baseline.impressions} показов и{" "}
                {t.baseline.clicks} кликов
              </p>
            )}
            <p>
              {r.job.startsWith("site:") && !t.baseline && t.implementedAt
                ? "Сравните статистику страницы после полного периода."
                : (outcomes[t.id] ?? outcome(t, sources))}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                void send(r, {
                  operation: "update",
                  taskId: t.id,
                  status: f.get("status"),
                  note: f.get("note"),
                })
              }}
              className="flex flex-wrap gap-3"
            >
              <select
                name="status"
                aria-label="Новый статус"
                className="border p-2 rounded"
                key={t.status}
                defaultValue={
                  t.status === "planned"
                    ? "in_progress"
                    : t.status === "in_progress"
                      ? "implemented"
                      : "planned"
                }
              >
                {Object.entries(labels).map(([v, l]) => (
                  <option value={v} key={v}>
                    {l}
                  </option>
                ))}
              </select>
              <input
                className="border p-2 rounded flex-1"
                name="note"
                key={"note" + t.status}
                required
                maxLength={2000}
                placeholder="Что изменили?"
              />
              <button className={btn} disabled={busy}>
                Сохранить
              </button>
            </form>
            <details>
              <summary className="cursor-pointer">История изменений</summary>
              {r.journal.events
                .filter((e) => e.taskId === t.id)
                .map((e) => (
                  <p key={e.id}>
                    {e.at.slice(0, 10)} · {e.note}
                  </p>
                ))}
            </details>
          </article>
        )),
      )}
    </div>
  )
}
