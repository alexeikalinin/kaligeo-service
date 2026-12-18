import { getChatLimit, type Tier } from "../gates"
export const CHAT_DAYS = 30
export function chatPolicy(
  job: { tier: Tier; completedAt: Date | null; status: string; chatMessagesUsed: number },
  now = Date.now(),
) {
  const limit = getChatLimit(job.tier),
    end = job.completedAt ? job.completedAt.getTime() + CHAT_DAYS * 86400000 : 0
  const expired = !!end && now >= end
  return {
    tier: job.tier,
    expiresAt: end ? new Date(end).toISOString() : null,
    expired,
    remaining: Math.max(0, limit - job.chatMessagesUsed),
    chatMessagesUsed: job.chatMessagesUsed,
    chatMessageLimit: limit,
    limitReached: job.chatMessagesUsed >= limit,
    canChat: job.status === "COMPLETED" && !!end && !expired && job.chatMessagesUsed < limit,
  }
}
