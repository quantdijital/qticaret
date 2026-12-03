import { createHmac } from "node:crypto"
import { parseKey, safeEqual } from "@qticaret/server-kit"
import { parseEnv } from "../../env"

/**
 * The summary e-mail's one-click way out (Özet e-postası): the link names
 * the staff member by their user id, signed so no one can turn off
 * someone else's summary, and does nothing else: it cannot sign in, read
 * or change anything but that one switch. Its own purpose in the MAC, so
 * no other token of ours (an unsubscribe's) is one. It does not expire.
 */

export const SUMMARY_OFF_PATH = "/summary-email/off"

const keyOf = (): Buffer => parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY")

const macOf = (key: Buffer, userId: string): string =>
  createHmac("sha256", key).update(`summary-off:v1:${userId}`, "utf8").digest("base64url")

// Medusa's user ids: `user_` and a ULID; nothing else is signed or read
const USER_ID = /^user_[0-9A-Z]{26}$/

/** `<user id>.<mac>`. */
export function summaryOffToken(userId: string, key = keyOf()): string {
  return `${userId}.${macOf(key, userId)}`
}

/** The user a token names, or null when it is not one of ours. */
export function userOfSummaryToken(token: string, key = keyOf()): string | null {
  const match = /^([^.]{1,64})\.([\w-]{43})$/.exec(token)
  if (!match?.[1] || !match[2] || !USER_ID.test(match[1])) {
    return null
  }
  return safeEqual(match[2], macOf(key, match[1])) ? match[1] : null
}

/** The link for the mail, on the backend's public address; null without one. */
export function summaryOffUrl(userId: string): string | null {
  const backend = parseEnv().BACKEND_URL
  return backend
    ? `${backend.replace(/\/+$/, "")}${SUMMARY_OFF_PATH}?${new URLSearchParams({ t: summaryOffToken(userId) }).toString()}`
    : null
}
