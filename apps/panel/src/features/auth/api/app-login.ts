import { STAFF_APP_HANDOFF_PATH } from "@qticaret/types/control-plane"
import { apiFetch, appTokens } from "@/lib/connection"
import { describeUserAgent } from "@/lib/user-agent"
import { answerKey, postGated } from "./gated-post"
import type { Credentials, MfaChallenge } from "./me"

/**
 * The app's shop sign-in (adr/0094 Ek 2026-12-11 §3): the same steps as
 * the web panel's (adr/0040 §2), with Medusa's token traded for the app's
 * session at the end instead of a cookie:
 * `POST /auth/user/emailpass` → (2FA) `POST /auth/mfa/challenges/:id/verify`
 * → `POST /auth/app-session`. No Turnstile in the app: the proof of work
 * the backend asks in its place is solved here (`postGated`). Coming from
 * the entry gate, its handoff stands in for the password
 * (`appRedeemHandoff`, adr/0094 Ek 2026-12-11b); the rest is the same.
 */

interface LoginAnswer {
  token?: string
  mfa_challenge?: MfaChallenge
  retry_after?: number
}

// Medusa's sign-in token between the password and the code; never stored
let pending: string | null = null

const failure = (status: number, body: { message?: unknown; code?: unknown }, retry?: unknown) =>
  Object.assign(new Error(typeof body.message === "string" ? body.message : ""), {
    status,
    code: answerKey(body),
    retry_after: typeof retry === "number" ? retry : null,
  })

/** "iPhone · iOS"-like, for the person's list of signed-in devices (at most 60 characters). */
export function deviceLabel(agent = navigator.userAgent): string | null {
  return describeUserAgent(agent)?.slice(0, 60) ?? null
}

async function openSession(token: string): Promise<void> {
  if (!appTokens) {
    throw new Error("app sign-in outside the app build")
  }
  await appTokens.open(token, deviceLabel())
}

export async function appSignIn(credentials: Credentials): Promise<MfaChallenge | null> {
  pending = null
  const answer = await postGated<LoginAnswer>("/auth/user/emailpass", credentials, null)
  const token = answer.body.token
  if (answer.status >= 400 || !token) {
    throw failure(answer.status, answer.body, answer.body.retry_after)
  }
  if (answer.body.mfa_challenge) {
    pending = token
    return answer.body.mfa_challenge
  }
  await openSession(token)
  return null
}

/**
 * The entry gate's handoff redeemed at the shop the app started on
 * (adr/0094 Ek 2026-12-11b): `POST /auth/app-handoff` answers as the
 * password sign-in does, a token for the app session or, with 2FA on, the
 * challenge and the token that waits for its code.
 */
export async function appRedeemHandoff(handoff: string): Promise<MfaChallenge | null> {
  pending = null
  const response = await apiFetch(STAFF_APP_HANDOFF_PATH, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ handoff }),
  })
  const body = (await response.json().catch(() => ({}))) as LoginAnswer & {
    message?: unknown
    code?: unknown
  }
  const token = body.token
  if (!response.ok || typeof token !== "string" || token === "") {
    throw failure(response.status, body, body.retry_after)
  }
  if (body.mfa_challenge) {
    pending = token
    return body.mfa_challenge
  }
  await openSession(token)
  return null
}

export async function appVerifyChallenge(input: {
  id: string
  method: "totp" | "recovery_code"
  code: string
}): Promise<void> {
  const response = await apiFetch(`/auth/mfa/challenges/${encodeURIComponent(input.id)}/verify`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      ...(pending ? { authorization: `Bearer ${pending}` } : {}),
    },
    body: JSON.stringify({ method: input.method, code: input.code }),
  })
  const body = (await response.json().catch(() => ({}))) as {
    token?: unknown
    message?: unknown
    code?: unknown
  }
  if (!response.ok || typeof body.token !== "string") {
    throw failure(response.status, body)
  }
  pending = null
  await openSession(body.token)
}

/** Signs out of the shop: the server ends the session, the device forgets it. */
export async function appSignOut(): Promise<void> {
  pending = null
  await appTokens?.end()
}
