import { z } from "@medusajs/framework/zod"

/**
 * The control plane's own VAPID key pair for platform staff push (adr/0094
 * Ek 2026-12-11): never the shops' pair (`STAFF_PUSH_VAPID_*`), so a key
 * leaked from a shop's settings cannot sign a push to platform staff.
 * Unset, push is off: nothing is sent and the panel says so. Messages name
 * the variable, never its value. The shop's copy: apps/backend/src/lib/staff-push/vapid.ts.
 */

// A P-256 public key (65 bytes) and private key (32 bytes), URL-safe base64 without padding
const PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/
const PRIVATE_KEY = /^[A-Za-z0-9_-]{43}$/

const isSubject = (value: string): boolean => {
  if (value.length > 200) {
    return false
  }
  if (/^mailto:[^\s@]+@[^\s@]+$/.test(value)) {
    return true
  }
  return URL.canParse(value) && new URL(value).protocol === "https:"
}

export const CP_PUSH_ENV = {
  CP_PUSH_VAPID_PUBLIC_KEY: z.string().regex(PUBLIC_KEY, "must be a VAPID public key").optional(),
  CP_PUSH_VAPID_PRIVATE_KEY: z
    .string()
    .regex(PRIVATE_KEY, "must be a VAPID private key")
    .optional(),
  // Who the push services may reach about the sender: mailto: or an https address
  CP_PUSH_VAPID_SUBJECT: z
    .string()
    .refine(isSubject, "must be a mailto: or https address")
    .optional(),
}

const NAMES = Object.keys(CP_PUSH_ENV) as (keyof typeof CP_PUSH_ENV)[]

type CpPushEnv = { [K in keyof typeof CP_PUSH_ENV]?: string | undefined }

/** All three or none. */
export function checkCpPushEnv(
  env: CpPushEnv,
  issue: (path: keyof typeof CP_PUSH_ENV, message: string) => void
): void {
  const set = NAMES.filter((name) => env[name] !== undefined)
  if (set.length > 0 && set.length < NAMES.length) {
    for (const name of NAMES.filter((each) => env[each] === undefined)) {
      issue(name, "is required with the other CP_PUSH_VAPID variables")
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
  const value = (name: keyof typeof CP_PUSH_ENV): string | null => {
    const raw = source[name]?.trim() ?? ""
    return raw !== "" && CP_PUSH_ENV[name].safeParse(raw).success ? raw : null
  }
  const subject = value("CP_PUSH_VAPID_SUBJECT")
  const publicKey = value("CP_PUSH_VAPID_PUBLIC_KEY")
  const privateKey = value("CP_PUSH_VAPID_PRIVATE_KEY")
  return subject && publicKey && privateKey ? { subject, publicKey, privateKey } : null
}
