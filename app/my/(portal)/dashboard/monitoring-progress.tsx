import { monthlyProgress } from "@/lib/report/monthly-progress"
import { chatPolicy } from "@/lib/report/chat-policy"
import Link from "next/link"
import { prisma } from "@/lib/prisma"
import { completedPanel } from "@/lib/analysis/monitoring-cadence"
import { TIER_CONFIG, type Tier } from "@/lib/gates"

const date = (d: Date | string) => new Date(d).toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" })
const pct = (n: number) => (n * 100).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + "%"
export default async function MonitoringProgress({ clientId, market }: { clientId: string; market: string }) {
  const plans = await prisma.subscription.findMany({
    where: {
      clientId,
      market,
      OR: [
        { status: { in: ["ACTIVE", "PAST_DUE", "PENDING_FIRST_PAYMENT"] } },
        { status: "CANCELED", auditJobs: { some: { paidAt: { not: null } } } },
      ],
    },
    select: {
      id: true,
      tier: true,
      status: true,
      nextChargeAt: true,
      prepaidRemaining: true,
      renewalDisabled: true,
      auditJobs: {
        where: {
          clientId,
          market,
          paidAt: { not: null },
          OR: [{ source: null }, { source: { not: "qa-acceptance" } }],
        },
        orderBy: { paidAt: "desc" },
        take: 6,
        select: {
          id: true,
          companyName: true,
          websiteUrl: true,
          tier: true,
          chatMessagesUsed: true,
          selectedPlatforms: true,
          generatedQueries: true,
          queryResults: { select: { query: true, platform: true, response: true } },

          status: true,
          completedAt: true,
          paidAt: true,
          subscriptionActiveUntil: true,
          recurringFrequency: true,
          analysisSnapshot: true,
          report: { select: { overallScore: true } },
        },
      },
    },
  })
  if (!plans.length) return null
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Мой мониторинг</h2>
      {plans.map((plan) => {
        const [latest, previous] = plan.auditJobs
        const periods = plan.auditJobs
          .filter((j) => j.status === "COMPLETED" && j.completedAt && j.report)
          .map((j, i, list) => {
            const prior = list[i + 1]
            return {
              job: j,
              progress: monthlyProgress(
                j,
                prior?.tier === j.tier && prior?.websiteUrl === j.websiteUrl ? prior : undefined,
              ),
            }
          })
        const start = periods.at(-1)?.progress,
          end = periods[0]?.progress
        const change =
          start && end && periods.length > 1 && periods.slice(0, -1).every((x) => x.progress?.comparable)
            ? end.score - start.score
            : null
        const panel = completedPanel(latest?.analysisSnapshot)
        const current = latest?.status === "COMPLETED" ? latest.report?.overallScore : null
        const before = previous?.status === "COMPLETED" ? previous.report?.overallScore : null
        const mid =
          latest?.recurringFrequency === "monthly" && latest.paidAt && latest.subscriptionActiveUntil
            ? new Date((latest.paidAt.getTime() + latest.subscriptionActiveUntil.getTime()) / 2)
            : null
        return (
          <article
            className="rounded-2xl border p-5 space-y-4"
            style={{ borderColor: "var(--rule)", background: "var(--bone-2)" }}
            key={plan.id}
          >
            <strong>
              {latest?.companyName} · {TIER_CONFIG[plan.tier as Tier]?.displayName ?? plan.tier}
            </strong>
            <div className="grid gap-4 md:grid-cols-3 text-sm">
              <div>
                Полный аудит
                <p className="text-lg font-semibold">
                  {current != null
                    ? (before != null && periods[0]?.progress?.comparable ? before + "% → " : "") +
                      current +
                      "%"
                    : !latest
                      ? "Ожидаем оплату"
                      : latest.status === "FAILED"
                        ? "Нужна повторная проверка"
                        : "Готовим отчёт"}
                </p>
                {latest?.completedAt && date(latest.completedAt)}
              </div>
              <div>
                Короткий замер
                <p className="font-semibold">
                  {panel
                    ? pct(panel.before) + " → " + pct(panel.after)
                    : mid && mid.getTime() > Date.now()
                      ? "Ориентировочно " + date(mid)
                      : "Пока нет полного результата"}
                </p>
                {panel && date(panel.at) + " · "}Только часть вопросов, отдельно от полного аудита.
              </div>
              <div>
                {plan.status === "CANCELED"
                  ? "История подписки"
                  : plan.prepaidRemaining > 0
                    ? "Оплаченный аудит"
                    : "Продление"}
                <p className="font-semibold">
                  {plan.status === "CANCELED"
                    ? "Продление отключено"
                    : plan.status === "PAST_DUE"
                      ? "Платёж не прошёл"
                      : plan.status === "PENDING_FIRST_PAYMENT"
                        ? "Ожидаем привязку карты"
                        : plan.nextChargeAt
                          ? date(plan.nextChargeAt)
                          : "Дата уточняется"}
                </p>
                {plan.status === "CANCELED"
                  ? "Новых списаний не будет."
                  : plan.prepaidRemaining > 0
                    ? `Без списания. Осталось оплаченных отчётов — ${plan.prepaidRemaining}.${plan.renewalDisabled ? " Продление отключено." : ""}`
                    : "После оплаты начнётся новый аудит."}
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-sm underline">
              {plan.auditJobs.slice(0, 2).map((j, i) =>
                j.status === "COMPLETED" && j.report ? (
                  <Link key={j.id} href={`/my/audits/${j.id}`}>
                    {i ? "Предыдущий отчёт" : previous ? "Сравнительный отчёт" : "Первый отчёт"}
                  </Link>
                ) : null,
              )}
              <Link href="/my/billing">Управление подпиской</Link>
            </div>
            {!!periods.length && (
              <div className="space-y-3">
                <h3 className="font-semibold">Последние замеры · до шести периодов</h3>
                <p className="text-xs">
                  Доля ответов с упоминанием без подсказки бренда. Для динамики нужны одинаковые вопросы,
                  правила и платформы. Рост не доказывает эффект отдельной правки.
                </p>
                {change !== null && start && end && (
                  <p className="font-semibold">
                    За {periods.length} замеров · {start.score}% → {end.score}% ({change > 0 ? "+" : ""}
                    {change} п. п.)
                  </p>
                )}
                {periods.map(({ job, progress: p }, i) => {
                  const prior = periods[i + 1]?.progress
                  const delta = p?.comparable && prior ? p.score - prior.score : null
                  const policy = chatPolicy(job)
                  return (
                    <details key={job.id} open={i === 0} className="rounded-xl border bg-white p-3 text-sm">
                      <summary className="cursor-pointer">
                        <span className="inline-flex items-center gap-3 w-[90%] flex-wrap">
                          <strong>{date(job.completedAt!)}</strong>
                          <span className="flex-1 h-2 rounded bg-[#EEEFE9] min-w-16">
                            <span
                              className="block h-full bg-[#709029] rounded"
                              style={{ width: (p?.score ?? 0) + "%" }}
                            />
                          </span>
                          {p ? p.score + "% · " + p.hits + "/" + p.total : "Нет данных для расчёта"}
                          {delta !== null && (
                            <strong>
                              {delta > 0 ? "+" : ""}
                              {delta} п. п.
                            </strong>
                          )}
                        </span>
                      </summary>
                      {p && (
                        <div className="space-y-2 py-3">
                          {i + 1 < periods.length && (
                            <p>
                              {p.comparable
                                ? "По сравнению с прошлым замером упоминание появилось в " +
                                  p.gains +
                                  " ответах, исчезло в " +
                                  p.losses +
                                  "."
                                : "Состав или полнота замеров различаются. Динамику не рассчитываем."}
                            </p>
                          )}
                          <p>
                            <strong>Что обнаружили</strong> · {p.evidence}
                          </p>
                          <p>
                            <strong>Что проверить</strong> · {p.task}
                          </p>
                          <p>{p.check}</p>
                          <Link className="inline-block underline" href={`/my/search?job=${job.id}#plan`}>
                            Взять задачу месяца в работу →
                          </Link>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-3 pt-2 underline">
                        <Link href={`/my/audits/${job.id}`}>Отчёт за период</Link>
                        <Link href={`/my/audits/${job.id}?chat=1`}>
                          {policy.canChat ? "Спросить AI · осталось " + policy.remaining : "История чата"}
                        </Link>
                      </div>
                    </details>
                  )
                })}
              </div>
            )}
          </article>
        )
      })}
    </section>
  )
}
