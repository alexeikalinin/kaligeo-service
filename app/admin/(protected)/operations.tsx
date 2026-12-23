import {spendingSinceCheck} from "@/lib/provider-spending"
import { prisma } from "@/lib/prisma"
import { providerStatus } from "@/lib/provider-status"
import Link from "next/link"

export default async function Operations({ market }: { market: string }) {
  const scope = market === "all" ? {} : { market }
  const [subscriptions, platforms, waiting, missing, incomplete, panels] = await Promise.all([
    prisma.subscription.findMany({
      where: { ...scope, status: { not: "CANCELED" } },
      select: {
        id: true,
        tier: true,
        status: true,
        nextChargeAt: true,
        lastChargeError: true,
        auditJobs: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, companyName: true } },
      },
      orderBy: { nextChargeAt: "asc" },
    }),
    providerStatus(),
    prisma.auditJob.findMany({
      where: { ...scope, status: "PENDING", source: "renewal-pending", paidAt: { not: null } },
      select: { id: true, companyName: true },
    }),
    prisma.auditJob.findMany({
      where: {
        ...scope,
        paidAt: { not: null },
        subscriptionId: null,
        tier: { in: ["MONITOR_START", "MONITOR_PRO", "MONITOR_AGENT"] },
      },
      select: { id: true, companyName: true },
    }),
    prisma.auditJob.findMany({
      where: {
        ...scope,
        subscriptionActiveUntil: { gt: new Date() },
        subscriptionId: { not: null },
        OR: ["partial", "failed"].map((state) => ({
          analysisSnapshot: { path: ["monitoringCadence", "state"], equals: state },
        })),
      },
      select: { id: true, companyName: true },
    }),
    prisma.$queryRaw<Array<{id:string;companyName:string;panel:{before:number;after:number}}>>`
     SELECT id,"companyName","analysisSnapshot"#>'{monitoringCadence,panel}' AS panel FROM "AuditJob"
     WHERE (${market}='all' OR market=${market}) AND "subscriptionId" IS NOT NULL
       AND "analysisSnapshot"#>>'{monitoringCadence,state}'='completed'
       AND "analysisSnapshot"#>'{monitoringCadence,panel}' IS NOT NULL
     ORDER BY "analysisSnapshot"#>>'{monitoringCadence,finishedAt}' DESC LIMIT 10`,
  ])
  const active = subscriptions.filter((s) => s.status === "ACTIVE")
  const upcoming = active.filter(
    (s) => s.nextChargeAt && s.nextChargeAt.getTime() <= Date.now() + 7 * 86400000,
  )
  const issues = subscriptions.filter((s) => s.status !== "ACTIVE" || s.lastChargeError || !s.nextChargeAt)
  const amounts=await spendingSinceCheck(platforms)
  const risks = platforms.filter((p) => p.warnings.length||amounts.get(p.platform)?.estimate?.low)
  return (
    <section className="grid gap-3 md:grid-cols-2 my-5">
      <details
        className="bg-white rounded-xl border p-4"
        open={!!issues.length || !!waiting.length || !!missing.length || !!incomplete.length}
      >
        <summary className="cursor-pointer font-semibold">
          Мониторинг · активны {active.length} · к списанию за 7 дней, включая просроченные {upcoming.length}
        </summary>
        <p className="mt-2 text-sm">
          Требуют проверки {issues.length + missing.length + incomplete.length} · оплачены и ждут запуска{" "}
          {waiting.length}
        </p>
        {missing.map((j) => (
          <Link className="block underline" key={j.id} href={"/admin/jobs/" + j.id}>
            {j.companyName} · оплата есть, подписка не привязана
          </Link>
        ))}
        {incomplete.map((j) => (
          <Link className="block underline" key={j.id} href={"/admin/jobs/" + j.id}>
            {j.companyName} · промежуточный замер неполный, динамика не подтверждена
          </Link>
        ))}
        {waiting.map((j) => (
          <Link className="block underline" key={j.id} href={"/admin/jobs/" + j.id}>
            {j.companyName} · проверить очередь
          </Link>
        ))}
        {[...issues, ...subscriptions.filter((s) => !issues.includes(s))].map((s) => {
          const job = s.auditJobs[0]
          const state = s.lastChargeError?.startsWith("RECONCILE:")
            ? "Сверить с банком до повтора · " + s.lastChargeError.slice(10)
            : s.status === "PAST_DUE"
              ? "Просрочка"
              : s.status === "PENDING_FIRST_PAYMENT"
                ? "Проверить привязку карты"
                : s.nextChargeAt
                  ? "Списание " + s.nextChargeAt.toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" })
                  : "Нет даты списания"
          return (
            <div key={s.id} className="mt-2 border-t pt-2 text-sm break-words">
              {job ? (
                <Link className="underline" href={"/admin/jobs/" + job.id}>
                  {job.companyName}
                </Link>
              ) : (
                s.id
              )}{" "}
              · {s.tier} · {state}
            </div>
          )
        })}
        {!!panels.length&&<div className="mt-4 border-t pt-3">
          <strong>Последние короткие проверки</strong>
          <p className="text-sm">Доля упоминаний на одних и тех же вопросах. Снижение нужно подтвердить повторным замером.</p>
          {panels.map(({id,companyName,panel})=><Link className="block my-1 underline" key={id} href={"/admin/jobs/"+id}>
            {companyName} · {Math.round(panel.before*100)}% → {Math.round(panel.after*100)}% {panel.after<panel.before?"· перепроверить":""}
          </Link>)}
        </div>}
      </details>
      <details className="rounded-xl border p-4 bg-white">
 <summary className="cursor-pointer font-semibold">Баланс и доступ к ИИ · проверить {risks.length} из {platforms.length}</summary>
 <p className="text-xs my-2">Общие счета могут использоваться несколькими моделями. Время минское.</p>
 {platforms.map(({platform,balance,at,warnings})=><Link className="block border-t py-2 text-sm" key={platform} href={"/admin/usage#reserve-"+platform}>
 <strong>{platform}</strong> · {amounts.get(platform)?.estimate && <strong>≈ {amounts.get(platform)?.estimate?.remaining.toFixed(2)} USD {amounts.get(platform)?.estimate?.low?"· пополнить":""} · </strong>}Сверка · {balance?`${balance.amount} ${balance.currency} · порог ${balance.threshold} · ${balance.source==="api"?"API":"вручную"} · ${at?.toLocaleString("ru-RU",{timeZone:"Europe/Minsk"})}`:"—"}
 <div className={warnings.length?"text-amber-800":"text-green-800"}>{warnings.join(" · ")||"Выше порога при сверке"} →</div>
 </Link>)}</details>
    </section>
  )
}
