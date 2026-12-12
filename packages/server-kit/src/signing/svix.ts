import { createHmac } from "node:crypto"
import { safeEqual } from "../security/timing-safe"

/**
 * Webhooks signed the Svix way (Resend's delivery reports, adr/0036):
 * HMAC-SHA256 over `id.timestamp.body` with the base64 key after `whsec_`,
 * one or more `v1,<base64>` signatures (space-separated while a secret
 * rotates), a timestamp within five minutes either side. Shared by the
 * shop's own `/hooks/resend` and the control plane's (adr/0036 Ek
 * 2026-12-11). Never throws on input.
 */

export const SVIX_TOLERANCE_SECONDS = 5 * 60

/** Svix's message id (`msg_…`), as far as a receiver keys on it. */
export const SVIX_ID = /^[\w-]{1,128}$/

export interface SvixSignedInput {
  secret: string
  id: string
  timestamp: string
  signature: string
  /** The exact text that was signed (the request's raw body). */
  body: string
  now?: Date
}

export function verifySvixSignature(input: SvixSignedInput): boolean {
  const seconds = Number(input.timestamp)
  const now = Math.floor((input.now ?? new Date()).getTime() / 1000)
  if (
    !/^\d{1,12}$/.test(input.timestamp) ||
    !Number.isInteger(seconds) ||
    Math.abs(now - seconds) > SVIX_TOLERANCE_SECONDS
  ) {
    return false
  }
  if (!SVIX_ID.test(input.id) || !input.secret.startsWith("whsec_")) {
    return false
  }
  const key = Buffer.from(input.secret.slice("whsec_".length), "base64")
  if (key.length === 0) {
    return false
  }
  const expected = createHmac("sha256", key)
    .update(`${input.id}.${input.timestamp}.${input.body}`, "utf8")
    .digest("base64")
  return input.signature
    .split(" ")
    .map((each) => each.split(","))
    .some(
      ([version, value]) => version === "v1" && value !== undefined && safeEqual(value, expected)
    )
}

/** A header's single value from Node's `IncomingHttpHeaders`; empty when absent or repeated. */
export const svixHeader = (
  headers: Record<string, string | string[] | undefined>,
  name: "svix-id" | "svix-timestamp" | "svix-signature"
): string => {
  const value = headers[name]
  return typeof value === "string" ? value : ""
}
