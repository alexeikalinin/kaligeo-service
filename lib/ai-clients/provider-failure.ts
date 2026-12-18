import { prisma } from "../prisma"
import { classifyProbeError } from "./provider-error"

// Keep only the safe classifier output. Never persist provider error bodies or prompts here.
export async function recordProviderFailure(platform: string, error: unknown) {
  const { reason, message } = classifyProbeError(error)
  if (!["payment","quota","authentication","access"].includes(reason)) return
  const result = { platform, status: "error", reason, message, checkedAt: new Date().toISOString() }
  try {
    await prisma.serviceInquiry.create({ data: { kind: "provider-failure", payload: { result } } })
  } catch {
    console.error("[provider-failure] Could not record diagnostic", platform)
  }
}
