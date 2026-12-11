import { sign } from "node:crypto"
import { registerProcessCache } from "../cache/process-caches"
import { errorSummary, logger } from "../logging"
import type { FcmAccount } from "../staff-push/fcm-account"
import type { PushPayload } from "../staff-push/payload"
import { readText } from "./transport"

/**
 * App push to a staff member's phone (adr/0094 §9) through FCM's HTTP v1
 * API: Android directly, iOS through APNs. No SDK: the service account
 * signs a token (RS256, node:crypto) traded at Google's OAuth endpoint for
 * an hour's access token (RFC 7523), as lib/auth/apple.ts signs Apple's;
 * firebase-admin would bring Firestore, Storage and their trees for one
 * POST. One try, a short timeout, as web push (lib/clients/web-push.ts): a
 * push lost is a bell alert still there. Redirects are refused (a Google
 * API that redirects would carry the bearer token elsewhere). A log line
 * names the service, the status and FCM's error code, never the device's
 * token.
 */

/**
 * `sent`; `gone`: the token is no more (the device is dropped); `failed`:
 * an answer blaming nothing else (counted, dropped at the limit); `unsent`:
 * nothing learnt of the device: this server's own fault (its account
 * refused, a message FCM would not take) or FCM's passing trouble (quota,
 * unavailable, internal, 5xx, a lost connection; security review L1).
 */
export type FcmOutcome = "sent" | "gone" | "failed" | "unsent"

/**
 * A send's outcome; `backOff`: FCM asked to wait (429, `Retry-After`), so
 * the device's next sends this round are skipped (security review L1).
 */
export interface FcmAnswer {
  outcome: FcmOutcome
  backOff: boolean
}

const TOKEN_URL = "https://oauth2.googleapis.com/token"
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
const TIMEOUT_MS = 10_000
// An alert a day old is in the bell; a phone back online need not get it
const TTL_SECONDS = 24 * 60 * 60
// An access token lives an hour; a fresh one is asked for a few minutes early
const TOKEN_LIFE_SECONDS = 60 * 60
const TOKEN_MARGIN_MS = 5 * 60 * 1000
const BODY_MAX = 8192
const FCM_ERROR_TYPE = "type.googleapis.com/google.firebase.fcm.v1.FcmError"
const BAD_REQUEST_TYPE = "type.googleapis.com/google.rpc.BadRequest"
const CODE = /^[A-Z_]{1,40}$/

// The token is no more: the app was removed, or it belongs to another project
const GONE_CODES = new Set(["UNREGISTERED", "SENDER_ID_MISMATCH"])
// This server's account or the project's APNs key: no device's fault
const SERVER_CODES = new Set(["THIRD_PARTY_AUTH_ERROR", "PERMISSION_DENIED", "UNAUTHENTICATED"])
// FCM's own passing trouble: no device's fault either (security review L1)
const TRANSIENT_CODES = new Set(["QUOTA_EXCEEDED", "RESOURCE_EXHAUSTED", "UNAVAILABLE", "INTERNAL"])

/** The access token being minted or held for one account; forgotten between test files. */
let held: { account: string; until: number; token: Promise<string | null> } | null = null
registerProcessCache(() => {
  held = null
})

const accountKey = (account: FcmAccount) =>
  `${account.projectId}/${account.clientEmail}/${account.keyId ?? ""}`

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")

// At most `BODY_MAX` read from the stream, never the whole answer (security review I2, PR #738)
const bodyOf = async (response: Response): Promise<unknown> => {
  try {
    return JSON.parse(await readText(response, BODY_MAX)) as unknown
  } catch {
    return null
  }
}

// An answer not read: its stream cancelled, never left open; always null
const letGo = async (response: Response): Promise<null> => {
  try {
    await response.body?.cancel()
  } catch {
    // Already closed or errored: nothing held
  }
  return null
}

/** The signed assertion the token endpoint trades (Google's server-to-server OAuth). */
export function assertionOf(account: FcmAccount, nowSeconds: number): string {
  const header = { alg: "RS256", typ: "JWT", ...(account.keyId ? { kid: account.keyId } : {}) }
  const claims = {
    iss: account.clientEmail,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + TOKEN_LIFE_SECONDS,
  }
  const signing = `${base64url(header)}.${base64url(claims)}`
  const signature = sign("sha256", Buffer.from(signing), account.privateKey)
  return `${signing}.${signature.toString("base64url")}`
}

async function mint(account: FcmAccount): Promise<{ token: string; seconds: number } | null> {
  try {
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: assertionOf(account, Math.floor(Date.now() / 1000)),
      }).toString(),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const body = (await bodyOf(response)) as {
      access_token?: unknown
      expires_in?: unknown
    } | null
    if (!response.ok || typeof body?.access_token !== "string") {
      logger.warn({ event: "staff_push.fcm_auth_failed", status: response.status })
      return null
    }
    const seconds = typeof body.expires_in === "number" ? body.expires_in : TOKEN_LIFE_SECONDS
    return { token: body.access_token, seconds }
  } catch (error) {
    logger.warn({ event: "staff_push.fcm_auth_failed", status: null, err: errorSummary(error) })
    return null
  }
}

/** The account's access token, one minting shared by the sends waiting on it; null: refused. */
async function accessTokenOf(account: FcmAccount): Promise<string | null> {
  const key = accountKey(account)
  if (held?.account === key && held.until > Date.now()) {
    return held.token
  }
  const entry = {
    account: key,
    until: Date.now() + TOKEN_MARGIN_MS,
    token: mint(account).then((minted) => {
      if (!minted) {
        if (held === entry) {
          held = null
        }
        return null
      }
      entry.until = Date.now() + Math.max(minted.seconds * 1000 - TOKEN_MARGIN_MS, 60_000)
      return minted.token
    }),
  }
  held = entry
  return entry.token
}

/**
 * The store app's Android notification channel (`apps/panel/src/features/push/app-push-channel.ts`
 * creates it as the app starts): high importance, so a push shows as a
 * heads-up banner. Before the app has made it, Android falls back to
 * FCM's own default channel.
 */
export const FCM_ANDROID_CHANNEL = "shop_alerts"

/**
 * The FCM message a push sends: the same title, line, page and tag as a
 * browser's, no one's personal data (lib/staff-push/payload.ts). The tag
 * groups an iPhone's notifications (`thread-id`) and replaces an older one
 * on Android (`notification.tag`); Android posts it to the app's channel.
 */
export function fcmMessageOf(token: string, payload: PushPayload, nowSeconds: number) {
  return {
    message: {
      token,
      notification: { title: payload.title, body: payload.body },
      data: { url: payload.url },
      android: {
        ttl: `${String(TTL_SECONDS)}s`,
        notification: { tag: payload.tag, channel_id: FCM_ANDROID_CHANNEL },
      },
      apns: {
        headers: { "apns-expiration": String(nowSeconds + TTL_SECONDS) },
        payload: {
          aps: {
            alert: { title: payload.title, body: payload.body },
            "thread-id": payload.tag,
          },
        },
      },
    },
  }
}

interface FcmErrorBody {
  error?: {
    status?: unknown
    details?: { "@type"?: unknown; errorCode?: unknown; fieldViolations?: { field?: unknown }[] }[]
  }
}

/** FCM's error code (its own, else the status's name) and the fields a bad request names. */
export function fcmErrorOf(body: unknown): { code: string | null; fields: string[] } {
  const error = (body as FcmErrorBody | null)?.error
  const details = Array.isArray(error?.details) ? error.details : []
  const own = details.find((each) => each["@type"] === FCM_ERROR_TYPE)?.errorCode
  const code = typeof own === "string" ? own : error?.status
  const fields = details
    .filter((each) => each["@type"] === BAD_REQUEST_TYPE)
    .flatMap((each) => (Array.isArray(each.fieldViolations) ? each.fieldViolations : []))
    .flatMap((violation) => (typeof violation.field === "string" ? [violation.field] : []))
  return { code: typeof code === "string" && CODE.test(code) ? code : null, fields }
}

/**
 * What an answer says of the device. `INVALID_ARGUMENT` is a bad token
 * only when it names the token (Firebase's own caveat: the message may be
 * at fault); naming nothing or another field it is this server's message
 * (security review I3). Refusals of this server and FCM's passing trouble
 * say nothing of the device either.
 */
export function fcmOutcomeOf(status: number, body: unknown): FcmOutcome {
  if (status >= 200 && status < 300) {
    return "sent"
  }
  const { code, fields } = fcmErrorOf(body)
  if (code !== null && GONE_CODES.has(code)) {
    return "gone"
  }
  if (code === "INVALID_ARGUMENT") {
    return fields.includes("message.token") ? "gone" : "unsent"
  }
  const notTheDevice =
    status === 401 ||
    status === 403 ||
    status === 429 ||
    status >= 500 ||
    (code !== null && (SERVER_CODES.has(code) || TRANSIENT_CODES.has(code)))
  return notTheDevice ? "unsent" : "failed"
}

export async function sendFcm(
  account: FcmAccount,
  token: string,
  payload: PushPayload
): Promise<FcmAnswer> {
  const access = await accessTokenOf(account)
  if (!access) {
    return { outcome: "unsent", backOff: false }
  }
  let response: Response
  try {
    response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${account.projectId}/messages:send`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
        body: JSON.stringify(fcmMessageOf(token, payload, Math.floor(Date.now() / 1000))),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }
    )
  } catch (error) {
    // A lost connection or a timeout: nothing learnt of the device
    logger.warn({
      event: "staff_push.send_failed",
      service: "fcm",
      status: null,
      err: errorSummary(error),
    })
    return { outcome: "unsent", backOff: false }
  }
  if (response.status === 401) {
    // The access token was refused: the next send mints another
    held = null
  }
  // A sent message's answer (its name) is not needed: let go of it so the
  // connection goes back to the pool at once (security review L3, PR #745)
  const body = response.ok ? await letGo(response) : await bodyOf(response)
  const outcome = fcmOutcomeOf(response.status, body)
  const backOff = response.status === 429 || Boolean(response.headers.get("retry-after"))
  if (outcome === "failed" || outcome === "unsent") {
    logger.warn({
      event: "staff_push.send_failed",
      service: "fcm",
      status: response.status,
      code: fcmErrorOf(body).code,
      back_off: backOff,
    })
  }
  return { outcome, backOff: outcome !== "sent" && backOff }
}
