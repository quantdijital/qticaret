import type { MedusaContainer } from "@medusajs/framework/types"
import type { SubscriptionStatus, TenantStatus } from "@qticaret/types/control-plane"
import { notifyStaffLater } from "./notify"
import type { CpAlertKind } from "./payload"

/** What one day of a shop's billing did, as much as the alerts read (`advanceSubscriptionWorkflow`). */
export interface BillingDay {
  advanced: { status: { from: SubscriptionStatus; to: SubscriptionStatus } }
  move: { moved: boolean; to: TenantStatus; status: SubscriptionStatus | null }
}

const LATE: readonly SubscriptionStatus[] = ["past_due", "restricted"]

/**
 * The staff alerts a billing day raises (adr/0094 Ek 2026-12-11): a
 * subscription that has just fallen overdue, and a shop just restricted
 * for it (its grace over). Each once: only on the day the state changes.
 */
export function billingAlertsOf(day: BillingDay): CpAlertKind[] {
  const alerts: CpAlertKind[] = []
  const before = day.advanced.status.from
  const now = day.move.status ?? day.advanced.status.to
  if (!LATE.includes(before) && now === "past_due") {
    alerts.push("billing.past_due")
  }
  if (day.move.moved && day.move.to === "restricted") {
    alerts.push("billing.restricted")
  }
  return alerts
}

/**
 * The billing day's alerts sent, not waited for (PR #740 review İ4): a slow
 * push service never holds the billing run, and a failed push is never its
 * failure (`notifyStaffLater`).
 */
export function notifyBillingMoves(
  container: Pick<MedusaContainer, "resolve">,
  tenantId: string,
  day: BillingDay
): void {
  for (const kind of billingAlertsOf(day)) {
    notifyStaffLater(container, { kind, tenant_id: tenantId })
  }
}
