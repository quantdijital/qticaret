import type { TenantStatus } from "@qticaret/types/control-plane"

/**
 * A shop's closing and the deletion of its data (F16.11, adr/0061 §2,
 * docs/kvkk-envanter.md). The shop's database holds its orders and
 * invoices, which the law keeps longest: 10 years (TTK md. 82; VUK md. 253
 * says 5), the inventory's proposal until an adviser confirms it. So a
 * closed shop that ever took an order keeps its database, files and final
 * backup for that long; one that never did may be deleted at once.
 */

/** Years a closed shop's data is kept when it ever took an order (proposal, adviser pending). */
export const RETENTION_YEARS = 10

/** What the control plane knows of a shop's past when it is closed or removed. */
export interface ClosureEvidence {
  /** It was ever `active` (its status history). */
  went_live: boolean
  /** It ever sent a usage report (kept 90 days). */
  reported: boolean
  /** A kept report showed an order (reports leave archived orders out, and are an hour old). */
  had_orders: boolean
  /**
   * F16.11 review M1/M2: the shop's own count of every order it took
   * (`tenant:order-count`), asked in the run; null when it could not be
   * read (unknown); absent when not asked (a route's first look).
   */
  orders?: number | null
}

/**
 * Whether the law's window applies. Fail-safe (review M1): the data goes
 * at once only on the shop's own definite count of 0, for a shop that
 * never went live and never reported an order; anything unknown is kept.
 */
export const mustRetain = (evidence: ClosureEvidence): boolean =>
  !(evidence.orders === 0 && !evidence.went_live && !evidence.had_orders)

/** Until when a shop closed at `closedAt` keeps its data: its window's end, or at once. */
export function retainUntil(closedAt: Date, evidence: ClosureEvidence): Date {
  if (!mustRetain(evidence)) {
    return new Date(closedAt)
  }
  const until = new Date(closedAt)
  until.setUTCFullYear(until.getUTCFullYear() + RETENTION_YEARS)
  return until
}

/** The typed confirmation: the shop's slug exactly, spaces around it forgiven. */
export const confirmsSlug = (slug: string, typed: string): boolean => typed.trim() === slug

/** Where "Mağazayı kapat" may start: a shop that sells or ran (a closing one again, to finish). */
export const CLOSE_STARTS: readonly TenantStatus[] = [
  "active",
  "restricted",
  "suspended",
  "closing",
]

interface ClosureState {
  status: TenantStatus
  retain_until: Date | null
  purged_at: Date | null
}

/**
 * Why "Kurulumu kaldır" is refused, or null: only a shop still being set
 * up that never went live nor reported an order and, once asked (review
 * M2), whose own count says 0 orders; an unknown count refuses.
 */
export function removalProblem(
  tenant: Pick<ClosureState, "status">,
  evidence: ClosureEvidence
): string | null {
  if (tenant.status !== "provisioning") {
    return "cp.tenant_not_provisioning"
  }
  if (evidence.went_live || evidence.had_orders) {
    return "cp.tenant_went_live"
  }
  if (evidence.orders === null) {
    return "cp.order_count_unknown"
  }
  if (evidence.orders !== undefined && evidence.orders > 0) {
    return "cp.tenant_has_orders"
  }
  return null
}

/** Why "Kalıcı sil" is refused, or null: a closed shop past its window, not yet deleted. */
export function purgeProblem(tenant: ClosureState, now: Date): string | null {
  if (tenant.status !== "closed") {
    return "cp.tenant_not_closed"
  }
  if (tenant.purged_at) {
    return "cp.tenant_purged"
  }
  if (!tenant.retain_until || tenant.retain_until.getTime() > now.getTime()) {
    return "cp.retention_window"
  }
  return null
}

/**
 * Why "Yeniden aç" is refused, or null: a closed shop whose data is still
 * here (within its window, or past it and not yet deleted). One deleted is
 * restored from its final backup by hand (the runbook), never from here.
 */
export function reopenProblem(tenant: Pick<ClosureState, "status" | "purged_at">): string | null {
  if (tenant.status !== "closed") {
    return "cp.tenant_not_closed"
  }
  return tenant.purged_at ? "cp.reopen_needs_restore" : null
}
