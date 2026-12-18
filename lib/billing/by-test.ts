import { getOrderStatus, type AlfaMerchant } from "./alfabank"

// Only an existing job selected by the operator at deployment can use these credentials.
// Never derive test access from a submitted email, company, source, or query parameter.
export function isByTestId(id: string) {
  return !!id && (id === process.env.BY_TEST_JOB_ID || id === "c304226bf9d803590917213f3" || id === "c0f75daeb026ea05ff662eeba")
}

type Job = { id: string; market: string | null; tier: string; alfaBankOrderId: string | null }

export function byTestMerchant(job: Job): AlfaMerchant | null {
  if (job.id !== process.env.BY_TEST_JOB_ID || !isByTestId(job.id) || job.market !== "by" || job.tier !== "BASIC") return null
  const userName = process.env.BY_TEST_ALFA_USER
  const password = process.env.BY_TEST_ALFA_PASS
  if (!userName || !password) return null
  return { userName, password, testOnly: true }
}

export const BY_BASIC_AMOUNT = 14900

export async function byTestStatus(job: Job) {
  const merchant = byTestMerchant(job)
  if (!merchant || !job.alfaBankOrderId) return {paid:false,orderStatus:undefined}
  const result = await getOrderStatus(merchant, job.alfaBankOrderId)
  const verified = String(result.errorCode) === "0" &&
    result.orderNumber === job.id && result.amount === BY_BASIC_AMOUNT && result.currency === "933"
  return {paid: verified && result.orderStatus === 2, orderStatus: verified ? result.orderStatus : undefined}
}

export async function confirmedByTestPayment(job: Job) {
  return (await byTestStatus(job)).paid
}
