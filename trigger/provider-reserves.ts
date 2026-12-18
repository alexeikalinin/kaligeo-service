import {refreshDeepseek} from "../lib/deepseek-balance"
import { schedules } from "@trigger.dev/sdk/v3"
import { providerStatus } from "../lib/provider-status"
import { prisma } from "../lib/prisma"
import { notifyProviderReserve } from "../lib/notify"

// Passive only. No billable model requests.
export const checkReserves = schedules.task({
  id: "provider-reserves",
  cron: "17 * * * *",
  queue: { concurrencyLimit: 1 },
  run: async () => {
    if (process.env.PROVIDER_RESERVE_ALERTS !== "true") return { enabled: false }
    let rows=await providerStatus()
    const balance=rows.find(row=>row.platform==="DEEPSEEK")?.balance
    const auto=balance?.source==="api"
    const failed=auto&&!await refreshDeepseek(balance.currency,balance.threshold)
    if(auto&&!failed)rows=await providerStatus()
    const risks = rows
      .filter((row) => row.warnings.length)
      .map((row) => row.platform + " — " + row.warnings.join(", "))
      .sort()
    if(failed)risks.push("DEEPSEEK — не удалось обновить баланс")
    const previous = await prisma.serviceInquiry.findFirst({
      where: { kind: "provider-reserve-alert" },
      orderBy: { createdAt: "desc" },
    })
    if (!risks.length && !previous) return { alerts: 0 }
    if (
      JSON.stringify(previous?.payload) === JSON.stringify(risks) &&
      (!risks.length || Date.now() - previous!.createdAt.getTime() < 86400000)
    )
      return { unchanged: true }
    if (risks.length) await notifyProviderReserve(risks)
    await prisma.serviceInquiry.create({ data: { kind: "provider-reserve-alert", payload: risks } })
    return { alerts: risks.length }
  },
})
