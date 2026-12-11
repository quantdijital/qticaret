/** SES's bounce, complaint and tenant status events (SNS), docs/27 M1. */
export const SES_EVENTS_PATH = "/hooks/ses"
/** SES's receipt notifications for forwarding (SNS), docs/27 M6. */
export const SES_INBOUND_PATH = "/hooks/ses-inbound"
/** The shared Resend account's one webhook, handed on to its shops (adr/0036 Ek 2026-12-11). */
export const RESEND_EVENTS_PATH = "/hooks/resend"

/** The local redirect page's one public question (adr/0091 addendum 2026-12-02; development and test only). */
export const SHOP_ENTRY_PATH = "/public/shop-entry"

/** The staff app's entry gate: an e-mail's shops by a one-time code (adr/0094 Ek 2026-12-11 §5). */
export const APP_ENTRY_PATH = "/public/app-entry"

/**
 * The control plane's boundary (adr/0061 §1.1): Medusa's commerce routes
 * stay registered but unreachable. Only these paths are answered; every
 * other path is a 404 before any core middleware or handler runs. Paths
 * are compared as Express routes them (`routePathOf`: lower-cased, no
 * trailing slash), so `/ADMIN/Products/` is `/admin/products`.
 *
 * Exactly these (Ek C4: no reset, update or callback route until a flow
 * exists for it; no `/auth/token/refresh`, which mints a new token from
 * any good one and would make a token outlive every revocation):
 * - `/health`: liveness, nothing else
 * - `/auth/user/emailpass` (sign-in), `/auth/user/emailpass/register`
 *   (only with an invitation, api/http/register-gate.ts), `/auth/session`
 *   (open and end a session). Only the `user` actor: no customers here
 *
 * And what lies under these:
 * - `/auth/mfa/challenges/*`: a sign-in's 2FA step (C4). Medusa's own
 *   factor and recovery-code routes stay out: setting 2FA up goes through
 *   `/admin/cp/me/mfa*`, with its password, step-up and audit
 * - `/admin/cp/*`: the control plane's own admin API (Medusa authenticates
 *   every `/admin` route)
 * - `/tenant-api/*`: the shops' signed calls (adr/0061 §3.2)
 * - `/hooks/ses` (exact): SES's events through SNS, each message's AWS
 *   signature checked by its route (docs/27 M1)
 * - `/hooks/ses-inbound` (exact): SES's receipt notifications for
 *   forwarding, checked the same way (docs/27 M6)
 * - `/hooks/resend` (exact): the shared Resend account's delivery reports,
 *   each one's Svix signature checked by its route, then handed to the
 *   shop that sent the mail (adr/0036 Ek 2026-12-11); nothing else under `/hooks`
 * - `/public/shop-entry/*`: a shop code's local panel address, for the
 *   redirect page on a developer's machine (adr/0091 addendum
 *   2026-12-02); its route answers 404 to everything once deployed
 * - `/public/app-entry/*`: the staff app's entry gate (adr/0094 Ek
 *   2026-12-11 §5): `POST …/code` and `POST …/shops`, 404 while
 *   `STAFF_APP_ORIGINS` is unset (api/http/app-entry.ts). Nothing else
 *   under `/public`
 */
export const ALLOWED_EXACT: readonly string[] = [
  "/health",
  "/auth/user/emailpass",
  "/auth/user/emailpass/register",
  "/auth/session",
  SES_EVENTS_PATH,
  SES_INBOUND_PATH,
  RESEND_EVENTS_PATH,
]

export const ALLOWED_PREFIXES: readonly string[] = [
  "/auth/mfa/challenges",
  "/admin/cp",
  "/tenant-api",
  SHOP_ENTRY_PATH,
  APP_ENTRY_PATH,
]

/** Whether a route path (`routePathOf`) is one the control plane answers. */
export function isAllowedRoute(path: string): boolean {
  return (
    ALLOWED_EXACT.includes(path) ||
    ALLOWED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
  )
}
