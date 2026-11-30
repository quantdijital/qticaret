/**
 * Customer messages whose e-mail layout is fixed (docs/27 M3c, PR #584
 * güvenlik incelemesi, O1): each carries a one-time link or code, and
 * anyone can have it sent to any address. A taken-over admin account must
 * not be able to add its own button to an e-mail the shop's domain signs,
 * so these never open in the block editor and a layout stored for one is
 * ignored when it goes; their words stay editable. Mirrors
 * `@qticaret/types`' `email-layout.ts`, which the panel reads (a unit test
 * keeps them equal; the backend cannot import the ESM package's source).
 */
export const LOCKED_BODY_TEMPLATES: readonly string[] = [
  "account.password_reset",
  "account.verify_email",
  "order.access_link",
  "payment_link.sent",
  "stock.alert_confirm",
]

/** Whether a customer message's e-mail layout is fixed (a security e-mail). */
export const isLockedBodyTemplate = (name: string): boolean => LOCKED_BODY_TEMPLATES.includes(name)
