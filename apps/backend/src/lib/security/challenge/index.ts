import type { TurnstileGate } from "../turnstile"

/**
 * A proof of work the visitor's browser does instead of a picture puzzle
 * (F15.6, adr/0044 §1): find a `nonce` that makes SHA-256(salt + nonce)
 * start with `bits` zero bits. Cheap once, costly a thousand times. The
 * challenge is stateless, signed with the shop's keyed hash; its single
 * use is the caller's (a short-lived key in the shared store). The
 * mechanism is `@qticaret/server-kit`'s (the control plane's app entry
 * gate asks it too, adr/0094 Ek 2026-12-11b); the shop's scopes are here.
 */

export const CHALLENGE_SCOPES = [
  "register",
  "login",
  // A staff member's sign-in: its challenges are never a shopper's (the F15 review)
  "staff_login",
  "order_lookup",
  "stock_alert",
  "checkout",
  // F18 D10 (adr/0047): the storefront's contact form
  "contact",
  // F18: the storefront's newsletter box (each sends a confirmation e-mail)
  "newsletter",
  // adr/0025 Ek 2026-11-03: a gift card's balance asked by its code (a guess at a code)
  "gift_card",
] as const
export type ChallengeScope = (typeof CHALLENGE_SCOPES)[number]

/**
 * The proof asked in Turnstile's stead while Cloudflare cannot answer (adr/0044
 * Ek 2026-11-24): a scope of its own per gate, so a proof given past an
 * adaptive limit never stands for Turnstile at a gate that always asks it.
 */
export type FallbackScope = `ts_${TurnstileGate}`
export type AnyChallengeScope = ChallengeScope | FallbackScope
export const fallbackScope = (gate: TurnstileGate): FallbackScope => `ts_${gate}`

// BASE_BITS: about 260,000 tries on average, under a second on a phone
export {
  BASE_BITS,
  CHALLENGE_TTL_MS,
  MAX_BITS,
  checkChallenge,
  issueChallenge,
  solveChallenge,
  solves,
} from "@qticaret/server-kit"
export type { Challenge, ChallengeCheck } from "@qticaret/server-kit"
