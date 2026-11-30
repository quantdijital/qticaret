import { createHash, createHmac, randomBytes } from "node:crypto"
import { parseKey, safeEqual } from "@qticaret/server-kit"
import { parseEnv } from "../env"

/**
 * The marks a measured marketing e-mail carries (docs/27 M5, adr/0090 §9):
 * an open pixel and its links led through the backend. A token names the
 * counter the message adds to (`campaign:<id>`, `template:<name>:<month>`),
 * a random nonce that is stored nowhere (so an open cannot be traced back
 * to a person), and, only when the shop turned person-level tracking on
 * and the recipient consented at send time, the recipient's keyed hash.
 * Signed, so no one can count for a message that was never sent, and a
 * click's signature covers its target: the redirect leads only where the
 * message itself linked (no open redirect). A mark carries its expiry
 * (signed in), so an old message counts no more and a mark seen once
 * cannot feed the counters forever.
 */

export type MarkKind = "open" | "click"

export interface MetricToken {
  /** The counter: `campaign:<id>` or `template:<name>:<YYYY-MM>`. */
  key: string
  nonce: string
  /** The recipient's keyed hash, for a person-level row; null for counts alone. */
  person: string | null
  /** Unix seconds after which the mark counts nothing (a click still leads on). */
  exp: number
}

/**
 * How long a sent message's marks count: about 13 months, past any report
 * (the counters' estimate slots go after a year, MARK_KEEP_DAYS). An old
 * message opened later is not counted; its links still lead on.
 */
export const MARK_LIFETIME_DAYS = 396

/** The expiry a mark signed `now` carries. */
export const expiryOf = (now = new Date()): number =>
  Math.floor(now.getTime() / 1000) + MARK_LIFETIME_DAYS * 24 * 60 * 60

/** Whether a mark still counts at `now`. */
export const counts = (token: MetricToken, now = new Date()): boolean =>
  token.exp * 1000 > now.getTime()

/** Where the backend answers the marks (api/email-track). */
export const OPEN_PATH = "/email-track/open"
export const CLICK_PATH = "/email-track/click"

export const METRIC_KEY =
  /^(?:campaign:camp_[A-Za-z0-9]{1,60}|template:[a-z0-9][a-z0-9_.-]{0,60}:\d{4}-(?:0[1-9]|1[0-2]))$/
const NONCE = /^[\w-]{16}$/
const PERSON = /^[0-9a-f]{64}$/
const MAC = /^[\w-]{43}$/
const EXP = /^[1-9]\d{0,11}$/
/** A link longer than this is left as it is: no mail client needs more, the redirect refuses more. */
export const MAX_LINK = 2000

const keyOf = (): Buffer => parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY")

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url")
const unb64 = (text: string) => Buffer.from(text, "base64url").toString("utf8")

function macOf(secret: Buffer, kind: MarkKind, token: MetricToken, url: string): string {
  return createHmac("sha256", secret)
    .update(
      `email-metric:v2:${kind}:${token.key}:${token.nonce}:${token.person ?? "-"}:${String(token.exp)}:${url}`,
      "utf8"
    )
    .digest("base64url")
}

/** A fresh nonce: 96 random bits, base64url. */
export const newNonce = (): string => randomBytes(12).toString("base64url")

/** `<key, base64url>.<nonce>.<person or ->.<exp>.<mac>`; the click's mac covers `url`. */
export function signMark(kind: MarkKind, token: MetricToken, url = "", secret = keyOf()): string {
  return [
    b64(token.key),
    token.nonce,
    token.person ?? "-",
    String(token.exp),
    macOf(secret, kind, token, url),
  ].join(".")
}

/** What a mark names, or null when it is not one we signed (for this target). */
export function readMark(
  kind: MarkKind,
  raw: unknown,
  url = "",
  secret = keyOf()
): MetricToken | null {
  if (typeof raw !== "string" || raw.length > 400) {
    return null
  }
  const [rawKey, nonce, rawPerson, rawExp, mac, ...rest] = raw.split(".")
  if (rest.length > 0 || !rawKey || !nonce || !rawPerson || !rawExp || !mac) {
    return null
  }
  const key = unb64(rawKey)
  const person = rawPerson === "-" ? null : rawPerson
  if (
    !METRIC_KEY.test(key) ||
    !NONCE.test(nonce) ||
    (person !== null && !PERSON.test(person)) ||
    !EXP.test(rawExp) ||
    !MAC.test(mac)
  ) {
    return null
  }
  const token = { key, nonce, person, exp: Number(rawExp) }
  return safeEqual(mac, macOf(secret, kind, token, url)) ? token : null
}

/** A link a message may lead to through the redirect: an absolute http(s) address, not too long. */
export function linkable(url: string): boolean {
  if (url.length > MAX_LINK || !/^https?:\/\//i.test(url)) {
    return false
  }
  try {
    const parsed = new URL(url)
    return parsed.protocol === "https:" || parsed.protocol === "http:"
  } catch {
    return false
  }
}

/** The pixel's address on `backend`. */
export function openUrl(backend: string, token: MetricToken, secret = keyOf()): string {
  const query = new URLSearchParams({ t: signMark("open", token, "", secret) })
  return `${backend.replace(/\/+$/, "")}${OPEN_PATH}?${query.toString()}`
}

/** A link's address through the redirect on `backend`, its target signed in. */
export function clickUrl(
  backend: string,
  token: MetricToken,
  url: string,
  secret = keyOf()
): string {
  const query = new URLSearchParams({ t: signMark("click", token, url, secret), u: url })
  return `${backend.replace(/\/+$/, "")}${CLICK_PATH}?${query.toString()}`
}

/** Slots per counter and kind for the distinct estimate (lib/email-metrics/estimate.ts). */
export const MARK_SLOTS = 65_536

/** The slot a message's nonce marks: a hash of the random nonce, many messages to a slot. */
export function slotOf(nonce: string): number {
  return (
    createHash("sha256").update(`email-metric:slot:${nonce}`, "utf8").digest().readUInt32BE(0) %
    MARK_SLOTS
  )
}
