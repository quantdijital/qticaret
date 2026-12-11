import type { MedusaRequest } from "@medusajs/framework/http"
import { parseEnv } from "../../lib/env"
import { logger } from "../../lib/logging"
import { BASE_BITS, MAX_BITS } from "../../lib/security/challenge"
import type { TurnstileGate } from "../../lib/security/turnstile"
import { appOriginsOf } from "../../lib/staff/app-session/origins"
import { sharedRateLimitStore } from "./rate-limit"

/**
 * The staff app's way past Turnstile at staff sign-in (adr/0094 Ek 2026-12-11
 * §3): its WebView's origin can be no Turnstile hostname, so a tokenless
 * request from an origin `STAFF_APP_ORIGINS` names is asked the fallback
 * proof of work instead. The origin is the client's word, so any script can
 * claim it; this path is therefore asked more than Cloudflare's stand-in
 * (accepted risk, docs/04 §Kimlik doğrulama; App Attest / Play Integrity
 * before a public launch):
 * - a harder start (`APP_FALLBACK_BITS`), the per-address steps on top;
 * - a count of the path's asks over every address: past
 *   `APP_SPIKE_THRESHOLD` in a quarter of an hour, one warning per window
 *   (`security.staff_app_fallback_spike`). An alarm only, never harder
 *   proofs: challenges are free to ask, so a few addresses could push the
 *   count past it and make every real app user pay the cap for the window
 *   (security review of #743). The real fix is App Attest / Play Integrity;
 * - the asks logged (`security.staff_app_fallback`): gate, bits and the
 *   window's count so far only; the first of a window and then every
 *   `APP_LOG_EVERY`th, so an attack does not swell the logs (security
 *   review of #743).
 * The proofs are bound to the asking address (api/http/turnstile.ts) and
 * answered with no less than the app's start (`APP_FALLBACK_BITS`).
 */

// The gates the app answers with the fallback: staff sign-in only, never a customer's gate
const APP_GATES: ReadonlySet<TurnstileGate> = new Set<TurnstileGate>(["staff_login"])

/** The app path's starting difficulty: about 2 million tries (a second or two on a phone). */
export const APP_FALLBACK_BITS = 21
/** The app path's asks from every address in a window above which a warning is logged. */
export const APP_SPIKE_THRESHOLD = 200
/** After a window's first ask, one `security.staff_app_fallback` line per this many. */
export const APP_LOG_EVERY = 50
const APP_WINDOW_MS = 15 * 60 * 1000

/** Whether a tokenless request at this gate claims the staff app's origin. */
export function fromStaffApp(req: MedusaRequest, gate: TurnstileGate): boolean {
  const origin = req.headers.origin
  return (
    APP_GATES.has(gate) &&
    typeof origin === "string" &&
    appOriginsOf(parseEnv().STAFF_APP_ORIGINS).includes(origin)
  )
}

/**
 * The difficulty of an app-path ask, counted as one more over every address.
 * `addressBits` is what the fallback asks this address now (`fallbackBits`):
 * its steps above the base are added on top of the app's start. The
 * challenge's own bound (`MAX_BITS`, 24) caps the sum.
 */
export async function staffAppFallbackBits(
  gate: TurnstileGate,
  addressBits: number
): Promise<number> {
  // Not scaled per address: one count for the whole gate, whoever asks
  const { count } = await sharedRateLimitStore().hit(
    `fraud:turnstile:app-fallback:${gate}`,
    APP_WINDOW_MS
  )
  const spike = count > APP_SPIKE_THRESHOLD
  if (count === APP_SPIKE_THRESHOLD + 1) {
    logger.warn({
      event: "security.staff_app_fallback_spike",
      gate,
      threshold: APP_SPIKE_THRESHOLD,
      window_minutes: APP_WINDOW_MS / 60_000,
    })
  }
  const bits = Math.min(MAX_BITS, APP_FALLBACK_BITS + Math.max(0, addressBits - BASE_BITS))
  if (count === 1 || count % APP_LOG_EVERY === 0) {
    logger.info({ event: "security.staff_app_fallback", gate, bits, spike, count })
  }
  return bits
}
