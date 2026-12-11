import { z } from "zod"
import { tenantIdSchema } from "./signature"

/**
 * The staff app's sign-in, the control plane's half (adr/0094 Ek
 * 2026-12-11 §3, §5): the app's origins every shop is told, the shop's
 * signed staff directory, and the entry gate's two public routes that
 * list an e-mail's shops to its mailbox's owner only. Data and schemas
 * only; the shop and the control plane both read these.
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

/** The entry gate's public routes (`cp.<platform>`, Cloudflare Access bypassed for these only). */
export const APP_ENTRY_PATHS = Object.freeze({
  /** POST `{ email }`: always `202 { sent: true }`; a code goes only to a shop's staff address. */
  code: "/public/app-entry/code",
  /** POST `{ email, code }`: `200 { shops }`, or one and the same 400 for any wrong code. */
  shops: "/public/app-entry/shops",
})

/** The code sent: six digits, good for ten minutes and five tries. */
export const APP_ENTRY_CODE = /^\d{6}$/
export const APP_ENTRY_CODE_TTL_MS = 10 * 60 * 1000
export const APP_ENTRY_CODE_MAX_TRIES = 5

/** A request body at most (an address and a code). */
export const APP_ENTRY_MAX_BYTES = 1024

const email = z.email().max(254)

export const appEntryCodeRequestSchema = z.strictObject({ email })
export const appEntryShopsRequestSchema = z.strictObject({
  email,
  code: z.string().regex(APP_ENTRY_CODE),
})

/** A shop the app may sign in to: its code (`<code>.<platform>`), its name, its panel's origin. */
export interface AppEntryShop {
  code: string
  name: string
  panel_url: string
}

export interface AppEntryShopsAnswer {
  shops: AppEntryShop[]
}

/** Every wrong code (wrong, expired, used up, never sent) answers this one key. */
export const APP_ENTRY_CODE_INVALID = "cp.app_entry_code_invalid"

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
