import { headers } from "next/headers"
import { marketFromHost } from "@/lib/market"
import { NextResponse } from "next/server"
import { getClientSession } from "@/lib/client-session"
import { prisma } from "@/lib/prisma"

export async function POST(req?: Request) {
  const clientId = await getClientSession()
  if (!clientId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const market = marketFromHost((await headers()).get("host"))
  if (req?.headers.get("origin") && req.headers.get("origin") !== new URL(req.url).origin)
    return NextResponse.json({ error: "Недопустимый источник" }, { status: 403 })
  const id = req ? new URL(req.url).searchParams.get("id") : null
  const subscription = await prisma.subscription.findFirst({
    where: {
      ...(id ? { id } : {}),
      clientId,
      market,
      status: { in: ["ACTIVE", "PAST_DUE", "PENDING_FIRST_PAYMENT"] },
    },
    orderBy: { createdAt: "desc" },
  })

  if (!subscription) {
    return NextResponse.json({ error: "Активная подписка не найдена" }, { status: 404 })
  }

  if (subscription.lastChargeError?.startsWith("RECONCILE:"))
    return NextResponse.json({ error: "Платёж находится на сверке. Повторите позже." }, { status: 409 })
  const status = subscription.prepaidRemaining > 0 ? "ACTIVE" : "CANCELED"
  const updated = await prisma.subscription.updateMany({
    where: {
      id: subscription.id,
      clientId,
      market,
      updatedAt: subscription.updatedAt,
      status: subscription.status,
    },
    data: { status, renewalDisabled: true, canceledAt: new Date() },
  })
  if (!updated.count)
    return NextResponse.json({ error: "Статус изменился, обновите страницу" }, { status: 409 })
  return NextResponse.json({ subscription: { id: subscription.id, status, renewalDisabled: true } })
}
