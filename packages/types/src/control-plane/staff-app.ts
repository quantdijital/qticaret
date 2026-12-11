import { z } from "zod"
import { tenantIdSchema } from "./signature"

/**
 * The staff app's sign-in, the control plane's half (adr/0094 Ek
 * 2026-12-11 §3, §5): the app's origins every shop is told, the shop's
 * signed staff directory, and the one-step sign-in (Ek 2026-12-11b): the
 * gate's public route, the shop's internal one it asks and the handoff the
 * app redeems at the shop. Data and schemas only; the shop and the control
 * plane both read these.
 */

/**
 * The app's own origins (Capacitor's WebView on iOS and Android), the only
 * values `STAFF_APP_ORIGINS` may hold, on a shop and on the control plane.
 */
export const STAFF_APP_ORIGINS_ALLOWED = ["capacitor://localhost", "https://localhost"] as const
export type StaffAppOrigin = (typeof STAFF_APP_ORIGINS_ALLOWED)[number]

/**
 * `STAFF_APP_ORIGINS` as a list (comma-separated, spaces around commas
 * ignored, no repeats), or null when it names anything else or nothing.
 */
export function parseStaffAppOrigins(value: string): StaffAppOrigin[] | null {
  const origins = value.split(",").map((origin) => origin.trim())
  const allowed: readonly string[] = STAFF_APP_ORIGINS_ALLOWED
  if (
    origins.length === 0 ||
    origins.some((origin) => !allowed.includes(origin)) ||
    new Set(origins).size !== origins.length
  ) {
    return null
  }
  return origins as StaffAppOrigin[]
}

/**
 * The entry gate's public route (`cp.<platform>`, Cloudflare Access
 * bypassed for `/public/app-entry/*` only; adr/0094 Ek 2026-12-11b).
 */
export const APP_ENTRY_PATHS = Object.freeze({
  /**
   * POST `{ email, password }`: `200 { shops }`, each shop whose password
   * matched with its one-time handoff; one and the same 401 for anything
   * else (no shop, a wrong password, a shop that did not answer).
   */
  signIn: "/public/app-entry/sign-in",
})

/** A request body at most (an address and a password). */
export const APP_ENTRY_MAX_BYTES = 2048

const email = z.email().max(254)
/** A password as typed; never trimmed, never kept, never logged. */
const password = z.string().min(1).max(512)

export const appEntrySignInRequestSchema = z.strictObject({ email, password })

/** A shop the app may sign in to: its code (`<code>.<platform>`), its name, its panel's origin. */
export interface AppEntryShop {
  code: string
  name: string
  panel_url: string
}

/**
 * A shop whose password matched (adr/0094 Ek 2026-12-11b): its handoff,
 * redeemed once at the shop's own `POST /auth/app-handoff` within
 * `STAFF_APP_HANDOFF_TTL_MS`. `mfa_required`: redeeming it asks the
 * member's 2FA code next (the shop's own challenge), never a session.
 */
export interface AppEntrySignedInShop extends AppEntryShop {
  handoff: string
  mfa_required: boolean
}

export interface AppEntrySignInAnswer {
  shops: AppEntrySignedInShop[]
}

/** Every failed sign-in at the gate answers this one key (no shop, wrong password, no answer). */
export const APP_ENTRY_SIGN_IN_FAILED = "cp.app_entry_sign_in_failed"

/**
 * The shop's half (adr/0094 Ek 2026-12-11b): the control plane asks each
 * candidate shop over the platform's network, signed with its active key
 * (`signRequest`, `x-qt-tenant` = the shop's id). Not under a path the
 * shop's public proxy serves (nginx passes `/admin`, `/auth`, `/store`,
 * `/hooks`… only): reachable on the internal network alone.
 *
 * - `200 AppSignInShopAnswer`: the password matched a team member's login
 * - `401 staff_app.sign_in_failed`: anything else that is the member's
 *   (wrong password, no login, not on the team); counted by the shop's
 *   own sign-in lockout as its `POST /auth/user/emailpass` is
 * - `429 staff.sign_in_lockout`: that address is locked on this shop
 * - `401 signature.*`, `403 control_plane.wrong_tenant`, `404` unmanaged
 */
export const SHOP_APP_SIGN_IN_PATH = "/internal/control-plane/app-sign-in"
export const SHOP_APP_SIGN_IN_MAX_BYTES = 2048

export const shopAppSignInRequestSchema = z.strictObject({ email, password })

export interface AppSignInShopAnswer {
  handoff: string
  mfa_required: boolean
}

/** A handoff: `qth1.` and 256 random bits (base64url); only its keyed hash is kept. */
export const STAFF_APP_HANDOFF = /^qth1\.[A-Za-z0-9_-]{43}$/
/** A handoff is redeemed within a minute of its making, once. */
export const STAFF_APP_HANDOFF_TTL_MS = 60 * 1000

/** `POST /auth/app-handoff` on the shop (public, from the app). */
export const STAFF_APP_HANDOFF_PATH = "/auth/app-handoff"
export const staffAppHandoffRequestSchema = z.strictObject({
  handoff: z.string().regex(STAFF_APP_HANDOFF),
})

/**
 * The shop's staff directory (adr/0094 Ek §5): `PUT
 * /tenant-api/v1/staff-directory`, signed, hourly and when its staff
 * change. Its staff's e-mail addresses, the whole set each time: the
 * control plane keeps only their keyed hashes and replaces the shop's set
 * with each one. Strict: nothing else can be sent.
 */
export const STAFF_DIRECTORY_PATH = "/tenant-api/v1/staff-directory"
export const STAFF_DIRECTORY_VERSION = 1
export const STAFF_DIRECTORY_MAX_EMAILS = 500
export const STAFF_DIRECTORY_MAX_BYTES = 160 * 1024

export const staffDirectorySchema = z.strictObject({
  version: z.literal(STAFF_DIRECTORY_VERSION),
  tenant_id: tenantIdSchema,
  /** When the shop read its staff: an older set never replaces a newer one. */
  sent_at: z.iso.datetime(),
  emails: z.array(email).max(STAFF_DIRECTORY_MAX_EMAILS),
})
export type StaffDirectory = z.infer<typeof staffDirectorySchema>
