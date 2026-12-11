import { decide } from "../staff/permissions"
import type { StaffRole } from "../staff/permissions"
import type { Method } from "../staff/permission-rules"
import { ISSUE_TRIGGERS } from "../marketplaces/issues"
import { WHOLESALE_ORDER_TRIGGER } from "./feed"

/**
 * Which roles see which alerts (adr/0020, adr/0040). Every kind written to
 * the feed is named here, one of two ways; a kind named in neither (a new
 * writer forgotten here) is the owner's alone until it is: fail closed.
 * A unit test reads the files that write to the feed and checks each
 * `trigger_type` written as a literal, each template's values (from the
 * union type it is built on, listed in the test) and the two constants
 * against these lists; a kind built some other way is not caught there,
 * only kept from the other roles here.
 */

/** Every role's: an order's, a payment's trouble, a customer's message, stock, returns, invoices. */
export const OPEN_ALERTS: readonly string[] = [
  "orders.new_order",
  "orders.bank_transfer_pending",
  "orders.fraud_review",
  "orders.stock_short",
  // A cancelled order, a shopper's return request (adr/0094 §7): the order's number (and total)
  "orders.canceled",
  "returns.requested",
  "returns.refund_deadline_near",
  "payments.completion_stuck",
  "payments.refunded_before_order",
  "payments.shelf_restored",
  "payments.payment_beside_order",
  "payments.refund_incomplete",
  "payments.refund_unresolved",
  "payments.cancel_refund_order_open",
  // A paid order whose departure had no room (adr/0076 Ek): the order's number only
  "booking.confirm_failed",
  // A booking whose travelers could not be attached (adr/0076 §7): the order's number only
  "booking.travelers_attach_failed",
  // A cancelled booking's money left to staff, a departure's refund given up (adr/0076 Ek
  // D7a): the order's number and the departure's id only
  "booking.refund_by_hand",
  // A cancelled departure's share of cash on delivery (review O1 of #277): the order's number,
  // the departure's id and the share the server worked out
  "booking.cash_share_by_hand",
  "booking.departure_refund_given_up",
  "payments.orphan_recorded",
  "payments.orphan_refunded",
  "payments.orphan_refund_failed",
  "payments.orphan_order_exists",
  "payment_links.paid",
  "payment_links.prices_changed",
  "payment_links.out_of_stock",
  // An order from a link to look at (a second charge possible): the number and total only
  "payment_links.needs_review",
  "stock.low",
  "einvoice.issue_stopped",
  "einvoice.return_needed",
  "einvoice.return_invoice_due",
  "einvoice.expense_voucher_due",
  "contact_message.received",
  // Counts only (sent, refused, minutes): no address, nothing private in it
  "messaging.smtp_rejections",
  "messaging.email_daily_limit",
  "messaging.sms_daily_limit",
  // docs/27 M2: counts only (used, allowance, left)
  "messaging.email_credits_warn",
  "messaging.email_credits_exhausted",
  "messaging.email_fair_use",
  "campaigns.paused_complaints",
  // A planned chat action's outcome (adr/0093 Ek "Planlı eylemler"): its approver's alone, by
  // `receiver_id` (feed.ts `mine`), whatever their role
  "ai.action_ran",
  "ai.action_failed",
  "ai.action_reverted",
  "ai.action_revert_failed",
  "ai.action_reminder",
  "ai.action_cancelled",
  "ai.action_revert_cancelled",
  "ai.action_interrupted",
]

/**
 * The kinds closed to some roles, each named by one route, read as a
 * capability is (`capabilitiesOf`: one representative route, decided by
 * the same rules): the page the alert is about, or the work it asks for.
 */
export const ALERT_ACCESS: Readonly<Record<string, readonly [Method, string]>> = {
  // ADR-0068 §9: the wholesalers (the `wholesale` capability's route)
  [WHOLESALE_ORDER_TRIGGER]: ["GET", "/admin/wholesale/accounts"],
  // A wholesaler's cart priced off its list (PR #100): only its cart's id, but about wholesale
  "payments.wholesale_price_check": ["GET", "/admin/wholesale/accounts"],
  // A provider account changed, and by whom: the accounts' own page (private)
  "integration_credentials.changed": ["GET", "/admin/integrations/credentials"],
  // A hook turned off, with its host: the hooks' page (private)
  "webhooks.disabled": ["GET", "/admin/webhooks"],
  // The move from the old platform (the `migration` capability's route: the owner's)
  "migration.not_found_seen": ["POST", "/admin/migrations"],
  // The platform's support signed in (adr/0061 Ek "Destek erişimi"): the owner's alone, as its page
  "support_access.started": ["GET", "/admin/support-access"],
  // A planned chat action the shop must not lose (adr/0093 Ek 2026-12-05, PR #697 review C1, O1,
  // O3): the team's owners and admins, as the team's page
  "ai.action_team_cancelled": ["GET", "/admin/users"],
  "ai.action_team_reverted": ["GET", "/admin/users"],
  "ai.action_team_revert_failed": ["GET", "/admin/users"],
  "ai.action_team_interrupted": ["GET", "/admin/users"],
  // adr/0061 Ek "Destek talepleri": the platform answered a request, the owner's alone
  "support.reply": ["GET", "/admin/support-requests"],
  // The accounting program refusing records: sending them again
  "accounting.sync_stopped": ["POST", "/admin/accounting/syncs/:id/retry"],
  // A provider's statement not matching the orders: the money's (the `money` capability's route)
  "payments.statement_mismatch": ["POST", "/admin/orders/:id/refunds"],
  // The platform's AI credits low or gone ("Kredi azalınca haber ver"): who reads the wallet
  "ai.credits_low": ["GET", "/admin/ai/credits"],
  "ai.credits_empty": ["GET", "/admin/ai/credits"],
  // Today's exchange rate not taken (docs/24 D1-2): the international settings (the owner's)
  "exchange_rates.refresh_failed": ["POST", "/admin/platform-settings/international"],
  // A marketplace channel's trouble (pazaryeri-standardi §3): whoever sees the channel's page
  ...Object.fromEntries(
    ISSUE_TRIGGERS.map((trigger) => [
      `marketplaces.${trigger}`,
      ["GET", "/admin/marketplaces/:channel"] as const,
    ])
  ),
}

/**
 * The alert kinds (`trigger_type`) this role gets; null: every kind, the
 * unknown ones too (the owner). Anyone else gets the open kinds and the
 * closed ones their role reaches, never one named nowhere.
 */
export function visibleTriggers(role: StaffRole | null): string[] | null {
  if (role === "owner") {
    return null
  }
  if (role === null) {
    return []
  }
  return [
    ...OPEN_ALERTS,
    ...Object.entries(ALERT_ACCESS)
      .filter(([, [method, path]]) => decide(role, method, path).allowed)
      .map(([trigger]) => trigger),
  ]
}
