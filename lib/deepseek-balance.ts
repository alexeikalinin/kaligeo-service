import { prisma } from "./prisma"
import type { Balance } from "./provider-reserve"

export async function refreshDeepseek(currency: string, threshold: number) {
  const key = process.env.DEEPSEEK_API_KEY
  if (!key || !["CNY", "USD"].includes(currency) || !Number.isFinite(threshold) || threshold <= 0)
    return false
  try {
    const res = await fetch("https://api.deepseek.com/user/balance", {
      cache: "no-store",
      redirect: "error",
      headers: { Authorization: "Bearer " + key },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return false
    const data = await res.json()
    const raw = data.balance_infos?.find(
      (item: { currency: string }) => item.currency === currency,
    )?.total_balance
    if (
      typeof data.is_available !== "boolean" ||
      typeof raw !== "string" ||
      !/^[-]?\d+(?:\.\d+)?$/.test(raw) ||
      !Number.isFinite(Number(raw))
    )
      return false
    const value: Balance = {
      currency,
      threshold,
      amount: Number(raw),
      available: data.is_available,
      source: "api",
    }
    await prisma.serviceInquiry.create({
      data: { kind: "provider-balance", payload: { platform: "DEEPSEEK", ...value } },
    })
    return true
  } catch {
    return false
  }
}
