// Whole currency units. Convert to minor units only at the payment boundary.
export const BY_PRICES = {
  BASIC: 149,
  STANDARD: 449,
  ADVANCED: 699,
  MONITOR_START: 99,
  MONITOR_PRO: 399,
  MONITOR_AGENT: 599,
} as const
export const RU_PRICES = {
  BASIC: 4900,
  STANDARD: 13900,
  ADVANCED: 27900,
  MONITOR_START: 2990,
  MONITOR_PRO: 9990,
  MONITOR_AGENT: 19990,
} as const
export function tariffMinor(tier: string, market: string) {
  const prices = market === "by" ? BY_PRICES : market === "ru" ? RU_PRICES : null
  return prices && Object.hasOwn(prices, tier) ? prices[tier as keyof typeof BY_PRICES] * 100 : null
}

export function firstPayment(tier:string,market:string){
 const unit=tariffMinor(tier,market)
 if(!unit)return null
 const periods=market==="by"&&tier.startsWith("MONITOR_")?3:1
 return {periods,unit,amount:unit*periods}
}
