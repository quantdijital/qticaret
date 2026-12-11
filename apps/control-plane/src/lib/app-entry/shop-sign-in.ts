import { signRequest } from "@qticaret/server-kit"
import type { Ed25519Signer } from "@qticaret/server-kit"
import { SHOP_APP_SIGN_IN_PATH, STAFF_APP_HANDOFF } from "@qticaret/types/control-plane"
import { pushTargetProblem } from "../fleet/push-target"
import type { PushPolicy } from "../fleet/push-target"
import { readCapped } from "../read-capped"
import type { EntryTarget } from "./shops"

/**
 * The control plane asking one shop for the one-step sign-in (adr/0094 Ek
 * 2026-12-11b): `POST /internal/control-plane/app-sign-in` on the shop's
 * internal base URL (the platform's network, the plan push's allowlist:
 * `CP_TENANT_API_HOSTS`), signed with the control plane's active key over
 * the exact body, bound to the shop's id (`x-qt-tenant`) and a one-time
 * nonce. No redirect is followed, a few seconds at most, a small answer
 * read. The password is in the body only: never in a URL, a log or an error.
 */

export type ShopAnswer =
  | { outcome: "signed_in"; handoff: string; mfa_required: boolean }
  /** The shop's own "no" (a wrong password, no login, off the team, locked). */
  | { outcome: "refused" }
  /** No usable answer (unreachable, timed out, not a target, a 5xx, a malformed body). */
  | { outcome: "error"; reason: string }

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export const SHOP_SIGN_IN_TIMEOUT_MS = 4_000
const ANSWER_MAX_BYTES = 1024

/** A request ready to send: its URL, its signed headers, its exact body. */
export interface SignedShopCall {
  target: EntryTarget
  url: string | null
  problem: string | null
  headers: Record<string, string>
  body: string
}

/**
 * The calls for every target, signed with one signer (opened once for
 * them all). A target with no base URL, or one outside the policy, is kept
 * with its problem and never called.
 */
export function signShopCalls(
  targets: readonly EntryTarget[],
  credentials: { email: string; password: string },
  signer: Ed25519Signer,
  policy: PushPolicy
): SignedShopCall[] {
  const body = JSON.stringify({ email: credentials.email, password: credentials.password })
  return targets.map((target) => {
    const problem = target.apiBase ? pushTargetProblem(target.apiBase, policy) : "no_target"
    if (problem !== null || !target.apiBase) {
      return { target, url: null, problem: problem ?? "no_target", headers: {}, body: "" }
    }
    const headers = signRequest({
      method: "POST",
      path: SHOP_APP_SIGN_IN_PATH,
      tenantId: target.tenantId,
      body,
      signer,
    })
    return {
      target,
      url: new URL(SHOP_APP_SIGN_IN_PATH, target.apiBase).toString(),
      problem: null,
      headers,
      body,
    }
  })
}

/** What the shop's 200 says, held to the contract; null for anything else. */
export function signedInOf(raw: string): { handoff: string; mfa_required: boolean } | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  const answer = parsed as { handoff?: unknown; mfa_required?: unknown } | null
  if (
    typeof answer?.handoff !== "string" ||
    !STAFF_APP_HANDOFF.test(answer.handoff) ||
    typeof answer.mfa_required !== "boolean"
  ) {
    return null
  }
  return { handoff: answer.handoff, mfa_required: answer.mfa_required }
}

/** The shop's answer to a member whose sign-in failed there (the contract's 401). */
export const SHOP_SIGN_IN_FAILED = "staff_app.sign_in_failed"

const refusalOf = (raw: string): string | null => {
  if (raw.length > ANSWER_MAX_BYTES) {
    return null
  }
  try {
    const message = (JSON.parse(raw) as { message?: unknown } | null)?.message
    return typeof message === "string" ? message : null
  } catch {
    return null
  }
}

/** One shop asked; never throws. */
/** The shop's answer as text, read no further than its cap (a larger one: null). */
const answerText = async (response: Response): Promise<string | null> => {
  const bytes = await readCapped(response, ANSWER_MAX_BYTES).catch(() => null)
  return bytes === null ? null : bytes.toString("utf8")
}

export async function askShop(call: SignedShopCall, fetcher: Fetch = fetch): Promise<ShopAnswer> {
  if (call.url === null) {
    return { outcome: "error", reason: call.problem ?? "no_target" }
  }
  let response: Response
  try {
    response = await fetcher(call.url, {
      method: "POST",
      headers: { ...call.headers, "content-type": "application/json" },
      body: call.body,
      redirect: "manual",
      signal: AbortSignal.timeout(SHOP_SIGN_IN_TIMEOUT_MS),
    })
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError"
    return { outcome: "error", reason: timedOut ? "timeout" : "unreachable" }
  }
  if (response.status === 429) {
    await response.body?.cancel().catch(() => undefined)
    return { outcome: "refused" }
  }
  if (response.status === 401) {
    // The member's "no", told apart from a signature the shop refused (a key or clock to fix)
    const text = await answerText(response)
    return text !== null && refusalOf(text) === SHOP_SIGN_IN_FAILED
      ? { outcome: "refused" }
      : { outcome: "error", reason: "signature_refused" }
  }
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => undefined)
    return { outcome: "error", reason: `http_${String(response.status)}` }
  }
  const text = await answerText(response)
  const answer = text === null ? null : signedInOf(text)
  return answer ? { outcome: "signed_in", ...answer } : { outcome: "error", reason: "malformed" }
}
