import { randomBytes, randomUUID } from "node:crypto"
import { generateJwtToken } from "@medusajs/framework/utils"
import { hashPii, parseKey } from "@qticaret/server-kit"
import { parseEnv } from "../../env"

/**
 * The staff app's tokens (adr/0094 Ek 2026-12-11 §2). The access token is
 * Medusa's own JWT, signed with `jwtSecret`, so every
 * `authenticate("user", ["bearer"])` route takes it as it is; it lives a
 * quarter of an hour (Medusa verifies `exp`, ignoreExpiration off) and
 * names its session in `qt_app_session`. The refresh token is
 * `qta1.<session>.<256 random bits>`; only its keyed hash is ever stored,
 * and a refresh finds it by that hash with SQL equality (no constant-time
 * compare: a keyed hash of 256 random bits leaves timing nothing to learn).
 */

/** The claim naming an access token's app session (signed: it is part of `auth_context`). */
export const APP_SESSION_CLAIM = "qt_app_session"
export const ACCESS_TOKEN_SECONDS = 15 * 60
export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000
/** A sign-in token older than this is not exchanged for an app session. */
export const SIGN_IN_TOKEN_MAX_AGE_SECONDS = 10 * 60

const REFRESH_PREFIX = "qta1"
const SESSION_ID = /^appses_[0-9A-Za-z]{10,40}$/
const SECRET = /^[0-9A-Za-z_-]{43}$/

let hashKey: Buffer | undefined
const keyOf = () => (hashKey ??= parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY"))

/** A fresh refresh token for the session. */
export function newRefreshToken(sessionId: string): string {
  return `${REFRESH_PREFIX}.${sessionId}.${randomBytes(32).toString("base64url")}`
}

/** The session a refresh token names, or null when it is not one of ours. */
export function sessionOfRefreshToken(token: string): string | null {
  const [prefix, sessionId, secret, ...rest] = token.split(".")
  return prefix === REFRESH_PREFIX &&
    rest.length === 0 &&
    sessionId !== undefined &&
    SESSION_ID.test(sessionId) &&
    secret !== undefined &&
    SECRET.test(secret)
    ? sessionId
    : null
}

/** The keyed hash a refresh token is stored and found by. */
export function refreshHash(token: string, key: Buffer = keyOf()): string {
  return hashPii(token, key, "staff-app-refresh")
}

export interface AccessClaims {
  userId: string
  authIdentityId: string
  sessionId: string
  mfaEnabled: boolean
  mfaCompletedAt: Date | null
}

type JwtConfig = Parameters<typeof generateJwtToken>[1]

export interface JwtSettings {
  secret: NonNullable<JwtConfig["secret"]>
  options?: JwtConfig["jwtOptions"]
}

/** The claims of an access token, as Medusa's own sign-in token carries them. */
export function accessPayload(claims: AccessClaims): Record<string, unknown> {
  return {
    actor_id: claims.userId,
    actor_type: "user",
    auth_identity_id: claims.authIdentityId,
    auth_provider: "emailpass",
    mfa_enabled: claims.mfaEnabled,
    mfa_challenge_completed_at: claims.mfaCompletedAt?.toISOString() ?? null,
    app_metadata: { user_id: claims.userId },
    user_metadata: {},
    [APP_SESSION_CLAIM]: claims.sessionId,
    jti: randomUUID(),
  }
}

/** A signed access token for the session, a quarter of an hour long. */
export function signAccessToken(claims: AccessClaims, jwt: JwtSettings): string {
  return generateJwtToken(accessPayload(claims), {
    secret: jwt.secret,
    expiresIn: ACCESS_TOKEN_SECONDS,
    ...(jwt.options ? { jwtOptions: jwt.options } : {}),
  })
}

/** The app session an auth context (a verified token) or unverified claims name. */
export function appSessionOf(claims: Record<string, unknown> | null | undefined): string | null {
  const value = claims?.[APP_SESSION_CLAIM]
  return typeof value === "string" && SESSION_ID.test(value) ? value : null
}

// Control characters (C0, DEL, C1), format characters (bidi overrides and isolates, zero-width
// ones: security review of PR #735, I3) and line or paragraph separators
const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

/** A device label as the app sends it: unprintable characters out, trimmed, 60 at most. */
export function deviceLabelOf(value: string | undefined): string | null {
  const label = (value ?? "").replace(UNPRINTABLE, " ").trim()
  // Counted in code points: a cut never leaves half of a character
  return label === "" ? null : Array.from(label).slice(0, 60).join("")
}
