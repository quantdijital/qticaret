/**
 * Customer messages whose e-mail layout is fixed (docs/27 M3c, PR #584
 * güvenlik incelemesi, O1): each carries a one-time link or code, and
 * anyone can have it sent to any address (a password reset, an e-mail
 * check, an order link, a payment link, a stock alert confirmation). A
 * taken-over admin account must not be able to add its own button to an
 * e-mail the shop's domain signs, so these never open in the block editor
 * and a layout stored for one is ignored when it goes. Their words stay
 * editable. The backend refuses and ignores (its mirror,
 * `apps/backend/src/lib/messaging/locked-bodies.ts`, a unit test keeps
 * them equal); the panel says why.
 */
export const LOCKED_BODY_TEMPLATES = [
  "account.password_reset",
  "account.verify_email",
  "order.access_link",
  "payment_link.sent",
  "stock.alert_confirm",
] as const

export type LockedBodyTemplate = (typeof LOCKED_BODY_TEMPLATES)[number]

/** Whether a customer message's e-mail layout is fixed (a security e-mail). */
export const isLockedBodyTemplate = (name: string): boolean =>
  (LOCKED_BODY_TEMPLATES as readonly string[]).includes(name)
