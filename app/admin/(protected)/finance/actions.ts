"use server"
import { cookies } from "next/headers"
import { revalidatePath } from "next/cache"
import { matchesAdminSession } from "@/lib/admin-auth"
import { prisma } from "@/lib/prisma"
import { parseCosts } from "@/lib/billing/owner-finance"
async function authorize() {
  if (!matchesAdminSession((await cookies()).get("admin_session")?.value)) throw Error("Нет доступа")
}
export async function saveCosts(id: string, data: FormData) {
  await authorize()
  const costs = parseCosts(data)
  const job = await prisma.auditJob.findUniqueOrThrow({
    where: { id },
    select: { quotedMinor: true, paidAt: true },
  })
  if (!job.paidAt && costs.received !== undefined) throw Error("Оплата ещё не подтверждена")
  if ((costs.refund ?? 0) > (costs.received ?? job.quotedMinor ?? 0))
    throw Error("Возврат превышает полученную сумму")
  await prisma.auditJob.update({ where: { id }, data: { ownerCosts: costs } })
  revalidatePath("/admin/finance")
  revalidatePath("/admin")
}
export async function setRate(market: string, data: FormData) {
  await authorize()
  const fx = parseCosts(data).fx
  if (!fx || !["by", "ru"].includes(market)) throw Error("Проверьте курс")
  await prisma.serviceInquiry.create({ data: { kind: "finance-fx-" + market, payload: { fx } } })
  revalidatePath("/admin/finance")
  revalidatePath("/admin")
}
