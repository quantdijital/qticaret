import { randomInt, timingSafeEqual } from "node:crypto"

/**
 * A forwarding target's code and how it is shown (docs/27 M6), with no
 * key: the six-digit code lives a day, allows five attempts and is sent
 * again no sooner than a minute; the address is shown to the shop masked.
 */

export const CODE_TTL_MS = 24 * 60 * 60 * 1000
export const CODE_MAX_ATTEMPTS = 5
/** A new code is sent no sooner than this after the last. */
export const CODE_RESEND_MS = 60 * 1000

export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0")

export function codeMatches(expected: string, actual: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(actual)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** `ornek@gmail.com` → `o***@gmail.com`; the domain stays (the shop recognises its own). */
export function maskAddress(address: string): string {
  const at = address.lastIndexOf("@")
  if (at < 1) {
    return "***"
  }
  return `${address.slice(0, 1)}***${address.slice(at)}`
}
