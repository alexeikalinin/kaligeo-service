import {tariffMinor} from "./prices"
export function monitorPrice(tier:string,market:string){
 const amount=tier.startsWith("MONITOR_")?tariffMinor(tier,market):null
 return amount?{amount,currency:market==="by"?"933":"643"}:null
}
export function settledMonitorOrder(
  job: { id: string; tier: string; market: string; quotedMinor?:number|null },
  result: { paid: boolean; amount?: number; currency?: string; orderNumber?: string; errorCode?: number },
) {
  const price = monitorPrice(job.tier, job.market)
  return (
    !!price &&
    result.paid &&
    String(result.errorCode ?? 0) === "0" &&
    result.amount === (job.quotedMinor??price.amount) &&
    String(result.currency) === price.currency &&
    result.orderNumber === job.id
  )
}
