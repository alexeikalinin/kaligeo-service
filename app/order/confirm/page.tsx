import { notFound } from "next/navigation"
import { prisma } from "@/lib/prisma"
import { firstPayment } from "@/lib/billing/prices"
import Confirm from "./confirm"

export const metadata = {
  title: "Подтверждение подписки | KaliGEO",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
}
export default async function Page({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const { job } = await searchParams
  if (!job || job.length > 100) notFound()
  const order = await prisma.auditJob.findUnique({
    where: { id: job },
    select: { tier: true, market: true, paidAt: true, alfaBankOrderId: true },
  })
  if (!order || order.market !== "by" || order.paidAt || order.alfaBankOrderId) notFound()
  const offer = firstPayment(order.tier, "by")
  if (offer?.periods !== 3) notFound()
  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-bold">Подписка на мониторинг KaliGEO</h1>
      <p className="my-5">
        Сегодня {offer.amount / 100} BYN за три периода по 30 дней. В каждом периоде один аудит. Со следующего
        периода после 90 дней — {offer.unit / 100} BYN каждые 30 дней при включённом автопродлении.
      </p>
      <p>Отключить продление можно сразу в кабинете. Доступ к оплаченным периодам сохранится.</p>
      <Confirm jobId={job} amount={offer.amount} />
    </main>
  )
}
