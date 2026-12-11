import { createPrivateKey } from "node:crypto"
import type { KeyObject } from "node:crypto"
import { z } from "@medusajs/framework/zod"

/**
 * The platform's Firebase service account for the store app's push
 * (adr/0094 §9): FCM's HTTP v1 API, which reaches Android and, through
 * APNs, iOS. The control plane passes it to every shop (shop-env.ts,
 * shared settings) as the account's JSON key file, base64. Unset, app push
 * is off and browser push goes on alone. Messages name the variable, never
 * its value.
 */

// A key file is about 2.3 KB; base64 a third more
const RAW_MAX = 16_384
const BASE64 = /^[A-Za-z0-9+/_-]+={0,2}$/
// Google Cloud project ids: 6 to 30 lower-case letters, digits and hyphens; it goes into a path
const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/
const CLIENT_EMAIL = /^[a-z0-9-]{1,63}@[a-z0-9.-]{1,100}\.gserviceaccount\.com$/
const KEY_ID = /^[a-f0-9]{40}$/

export interface FcmAccount {
  projectId: string
  clientEmail: string
  /** The key file's `private_key_id`, the signed token's `kid`; null when the file has none. */
  keyId: string | null
  privateKey: KeyObject
}

/** The account in a base64 key file, or null: not a service account's key file. */
export function fcmAccountFrom(raw: string): FcmAccount | null {
  const text = raw.trim()
  if (text === "" || text.length > RAW_MAX || !BASE64.test(text)) {
    return null
  }
  try {
    const file = JSON.parse(Buffer.from(text, "base64").toString("utf8")) as Record<string, unknown>
    const { type, project_id, client_email, private_key, private_key_id } = file
    if (
      type !== "service_account" ||
      typeof project_id !== "string" ||
      !PROJECT_ID.test(project_id) ||
      typeof client_email !== "string" ||
      !CLIENT_EMAIL.test(client_email) ||
      typeof private_key !== "string"
    ) {
      return null
    }
    const privateKey = createPrivateKey(private_key)
    if (privateKey.asymmetricKeyType !== "rsa") {
      return null
    }
    return {
      projectId: project_id,
      clientEmail: client_email,
      keyId:
        typeof private_key_id === "string" && KEY_ID.test(private_key_id) ? private_key_id : null,
      privateKey,
    }
  } catch {
    return null
  }
}

export const STAFF_PUSH_FCM_ENV = {
  STAFF_PUSH_FCM_SERVICE_ACCOUNT: z
    .string()
    .refine(
      (value) => fcmAccountFrom(value) !== null,
      "must be a service account's key file, base64"
    )
    .optional(),
}

/** The account, or null: app push off on this server. */
export function fcmAccountOf(
  source: Record<string, string | undefined> = process.env
): FcmAccount | null {
  const raw = source["STAFF_PUSH_FCM_SERVICE_ACCOUNT"]
  return raw ? fcmAccountFrom(raw) : null
}
