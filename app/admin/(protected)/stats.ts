import {tariffMinor} from "@/lib/billing/prices"
export function decision(snapshot: unknown) {
  const s = snapshot as { businessMapReview?: {state:string}, questionReview?: {state:string} } | null
  if ((snapshot as {finalReview?:{state:string}}|null)?.finalReview?.state==="pending")return 3
  if (s?.businessMapReview?.state === "pending") return 1
  return s?.questionReview?.state === "pending" ? 2 : null
}

type Row = {
  quotedMinor?:number|null, id:string, market:string, source:string|null, tier:string, status:string,
  createdAt:Date, paidAt:Date|null, completedAt:Date|null, subscriptionId:string|null, baselineJobId?:string|null
}
export function businessStats(rows:Row[], start:Date, testId?:string) {
  const totals = { created:0, converted:0, paid:0, done:0, by:0, ru:0 }
  for (const j of rows) {
    if (j.id === testId || isHistoricalTest(j.id) || (j.subscriptionId && (j.baselineJobId || j.source==="renewal" || j.source==="renewal-pending")) || ["trial","qa-acceptance"].includes(j.source ?? "")) continue
    if (j.market !== "by" && j.market !== "ru") continue
    if (j.createdAt >= start) {
      totals.created++
      if (j.paidAt) totals.converted++
    }
    if (j.paidAt && j.paidAt >= start) {
      totals.paid++
      totals[j.market] += ((j.quotedMinor===undefined?tariffMinor(j.tier,j.market):j.quotedMinor)??0)/100
    }
    if (j.status === "COMPLETED" && j.completedAt && j.completedAt >= start) totals.done++
  }
  return { ...totals, conversion: totals.created ? (100*totals.converted/totals.created).toLocaleString("ru-RU",{ maximumFractionDigits:1 })+"%" : "—" }
}

export function isHistoricalTest(id:string) {
  return ["c74fd4880c3f713259e85d067", "c304226bf9d803590917213f3", "cmxs3ik4t000208ifzt0p8av9", "c0f75daeb026ea05ff662eeba", "c47decca971042c4c6b17f1d8", "ca79f73520188a918e69870ed"].includes(id)
}
