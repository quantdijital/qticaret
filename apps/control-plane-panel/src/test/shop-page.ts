import type { SubscriptionDetail } from "@/features/billing/api"
import type { ShopSummary } from "@/features/tenants/summary"
import type { Answer, Sent } from "./api"
import { USAGE_HEALTH } from "./usage-health"

/** A shop's subscription with nothing owed (stage two's status panel reads it). */
export const NO_SUBSCRIPTION: SubscriptionDetail = {
  subscription: null,
  charges: [],
  reminders: [],
  today: "2026-11-11",
  invoicing: "none",
}

export const QUIET_SUMMARY: ShopSummary = {
  support: { open: 0, waiting: 0, unread: 0, oldest_waiting_at: null },
  support_access: null,
}

/**
 * The reads the shop page's status panel makes besides the shop itself
 * (usage and health, subscription, summary), for a page test's stub:
 * null for any other call.
 */
export function shopPageAnswer(call: Sent): Answer | null {
  if (call.method !== "GET") return null
  if (/\/admin\/cp\/tenants\/[^/]+\/usage-health$/.test(call.path)) {
    return { status: 200, body: USAGE_HEALTH }
  }
  if (/\/admin\/cp\/tenants\/[^/]+\/subscription$/.test(call.path)) {
    return { status: 200, body: NO_SUBSCRIPTION }
  }
  if (/\/admin\/cp\/tenants\/[^/]+\/summary$/.test(call.path)) {
    return { status: 200, body: QUIET_SUMMARY }
  }
  return null
}
