import { APP_ENTRY_PATHS, APP_ENTRY_SIGN_IN_FAILED } from "@qticaret/types/control-plane"
import type { AppEntrySignedInShop } from "@qticaret/types/control-plane"
import { shopOrigin } from "@/lib/app/shops"
import { challengeHeader, solveChallenge } from "@/lib/challenge"
import type { Challenge } from "@/lib/challenge"
import { answerKey } from "./gated-post"

/**
 * The app's entry gate on the control plane (adr/0094 Ek 2026-12-11b):
 * the e-mail and password, once; the answer is every shop whose password
 * matched, each with a one-time handoff the app redeems at that shop.
 * Any failure is one and the same 401.
 */

export class EntryFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null
  ) {
    super(code ?? `http_${String(status)}`)
  }
}

/** The control plane's one key for any failed sign-in (no shop, wrong password, no answer). */
export const ENTRY_SIGN_IN_FAILED = APP_ENTRY_SIGN_IN_FAILED

export type SignedInShop = AppEntrySignedInShop

// An item as the gate sent it, before `mfa_required` is read as a boolean
type Candidate = Omit<SignedInShop, "mfa_required"> & { mfa_required?: unknown }

export function entryBase(configured = import.meta.env.VITE_APP_ENTRY_URL): string | null {
  const value = configured?.trim()
  if (!value) {
    return null
  }
  try {
    const url = new URL(value)
    return url.protocol === "https:" || (import.meta.env.DEV && url.protocol === "http:")
      ? url.origin
      : null
  } catch {
    return null
  }
}

// The gate asks one proof per request; a second ask means the first did not count
const MAX_PROOFS = 2

/**
 * A gate request: the gate first asks a proof of work (428 with a
 * challenge, security review H1), solved here and sent again in
 * `X-Challenge`.
 */
async function post<T>(path: string, body: unknown, fetcher: typeof fetch): Promise<T> {
  const base = entryBase()
  if (!base) {
    throw new EntryFailure(0, "app.entry_unconfigured")
  }
  let proof: Record<string, string> = {}
  for (let round = 0; ; round++) {
    const response = await fetcher(`${base}${path}`, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json", accept: "application/json", ...proof },
      body: JSON.stringify(body),
    })
    const answer = (await response.json().catch(() => ({}))) as T & {
      message?: unknown
      code?: unknown
      challenge?: Challenge
    }
    if (response.status === 428 && answer.challenge && round < MAX_PROOFS) {
      const nonce = await solveChallenge(answer.challenge)
      proof = challengeHeader(answer.challenge.token, nonce)
      continue
    }
    if (!response.ok) {
      throw new EntryFailure(response.status, answerKey(answer))
    }
    return answer
  }
}

const isSignedInShop = (value: unknown): value is Candidate => {
  const shop = value as Partial<Candidate> | null
  return (
    typeof shop?.code === "string" &&
    shop.code !== "" &&
    typeof shop.name === "string" &&
    typeof shop.panel_url === "string" &&
    shopOrigin(shop.panel_url) !== null &&
    typeof shop.handoff === "string" &&
    shop.handoff !== ""
  )
}

/** `POST /public/app-entry/sign-in`: the shops the password opened, each with its handoff. */
export async function appEntrySignIn(
  email: string,
  password: string,
  fetcher: typeof fetch = fetch
): Promise<SignedInShop[]> {
  const answer = await post<{ shops?: unknown }>(
    APP_ENTRY_PATHS.signIn,
    { email, password },
    fetcher
  )
  const shops: unknown[] = Array.isArray(answer.shops) ? answer.shops : []
  return shops.filter(isSignedInShop).map((shop) => ({
    code: shop.code,
    name: shop.name,
    panel_url: shop.panel_url,
    handoff: shop.handoff,
    mfa_required: shop.mfa_required === true,
  }))
}
