export type Balance = { amount: number; threshold: number; currency: string; source?:"api"; available?:boolean }
export function parseBalance(amount: string, threshold: string, currency: string): Balance {
  const valid = (value: string) => /^\d{1,10}([.,]\d{1,2})?$/.test(value)
  if (
    !valid(amount) ||
    !valid(threshold) ||
    Number(threshold.replace(",", ".")) <= 0 ||
    !["USD", "RUB", "BYN", "EUR","CNY"].includes(currency)
  )
    throw Error("Проверьте сумму, валюту и порог")
  return {
    amount: Number(amount.replace(",", ".")),
    threshold: Number(threshold.replace(",", ".")),
    currency,
  }
}
export function reserveWarnings(
  balance: Balance | null,
  at: Date | null,
  probe: { status: string; reason?: string; checkedAt: string } | undefined,
  now = Date.now(),
) {
  const warnings: string[] = []
  if (!balance || !at) warnings.push("Остаток неизвестен")
  else {
    if(balance.available===false)warnings.push("Провайдер сообщает о нехватке средств")
    if (balance.amount <= balance.threshold) warnings.push("Остаток на пороге или ниже")
    if (now - at.getTime() >= 86400000) warnings.push("Обновите остаток")
  }
  if (probe && probe.status !== "ok")
    warnings.push(
      probe.reason === "payment"
        ? "Ошибка оплаты API"
        : probe.reason === "quota"
          ? "Исчерпана квота"
          : "Ошибка доступа к API",
    )
  if (!probe || !(Date.parse(probe.checkedAt) > now - 86400000)) warnings.push("Нет свежей проверки API")
  return warnings
}
