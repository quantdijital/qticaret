import { z } from "@medusajs/framework/zod"
import { isHttpsUrl } from "../security/https-url"

/**
 * The platform's one VAPID key pair for staff push (adr/0094 §6): the
 * control plane passes it to every shop (shop-env.ts, shared settings).
 * Unset, push is off: nothing is sent and the panel says so. Messages name
 * the variable, never its value.
 */

// A P-256 public key (65 bytes) and private key (32 bytes), URL-safe base64 without padding
const PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/
const PRIVATE_KEY = /^[A-Za-z0-9_-]{43}$/

const isSubject = (value: string): boolean =>
  value.length <= 200 && (/^mailto:[^\s@]+@[^\s@]+$/.test(value) || isHttpsUrl(value))

export const STAFF_PUSH_ENV = {
  STAFF_PUSH_VAPID_PUBLIC_KEY: z
    .string()
    .regex(PUBLIC_KEY, "must be a VAPID public key")
    .optional(),
  STAFF_PUSH_VAPID_PRIVATE_KEY: z
    .string()
    .regex(PRIVATE_KEY, "must be a VAPID private key")
    .optional(),
  // Who the push services may reach about the sender: mailto: or an https address
  STAFF_PUSH_VAPID_SUBJECT: z
    .string()
    .refine(isSubject, "must be a mailto: or https address")
    .optional(),
}

const NAMES = Object.keys(STAFF_PUSH_ENV) as (keyof typeof STAFF_PUSH_ENV)[]

type StaffPushEnv = { [K in keyof typeof STAFF_PUSH_ENV]?: string | undefined }

/** All three or none. */
export function checkStaffPushEnv(
  env: StaffPushEnv,
  issue: (path: string, message: string) => void
): void {
  const set = NAMES.filter((name) => env[name] !== undefined)
  if (set.length > 0 && set.length < NAMES.length) {
    for (const name of NAMES.filter((each) => env[each] === undefined)) {
      issue(name, "is required with the other staff push variables")
    }
  }
}

export interface VapidDetails {
  subject: string
  publicKey: string
  privateKey: string
}

/** The key pair, or null: push off on this server. */
export function vapidOf(
  source: Record<string, string | undefined> = process.env
): VapidDetails | null {
  const value = (name: keyof typeof STAFF_PUSH_ENV): string | null => {
    const raw = source[name]?.trim() ?? ""
    return raw !== "" && STAFF_PUSH_ENV[name].safeParse(raw).success ? raw : null
  }
  const subject = value("STAFF_PUSH_VAPID_SUBJECT")
  const publicKey = value("STAFF_PUSH_VAPID_PUBLIC_KEY")
  const privateKey = value("STAFF_PUSH_VAPID_PRIVATE_KEY")
  return subject && publicKey && privateKey ? { subject, publicKey, privateKey } : null
}
