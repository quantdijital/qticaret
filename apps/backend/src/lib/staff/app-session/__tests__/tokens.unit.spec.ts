import { getAuthContextFromJwtToken } from "@medusajs/framework/http"
import {
  ACCESS_TOKEN_SECONDS,
  APP_SESSION_CLAIM,
  SESSION_LIFETIME_MS,
  appSessionOf,
  deviceLabelOf,
  newRefreshToken,
  refreshHash,
  sessionOfRefreshToken,
  signAccessToken,
} from "../tokens"
import type { AccessClaims } from "../tokens"

// Throwaway values for these tests only
const JWT = { secret: "test-only-jwt-secret-0123456789abcdef" }
const KEY = Buffer.alloc(32, 7)
const OTHER_KEY = Buffer.alloc(32, 9)
const SESSION = "appses_01JTESTSESSION0000000000"

const claims = (fields: Partial<AccessClaims> = {}): AccessClaims => ({
  userId: "user_1",
  authIdentityId: "authid_1",
  sessionId: SESSION,
  mfaEnabled: true,
  mfaCompletedAt: new Date("2026-12-11T10:00:00.000Z"),
  ...fields,
})

/** The token as Medusa's `authenticate("user", ["bearer"])` reads it, or null. */
const verified = (token: string) =>
  getAuthContextFromJwtToken(`Bearer ${token}`, JWT.secret, ["bearer"], ["user"]) as Record<
    string,
    unknown
  > | null

afterEach(() => {
  jest.restoreAllMocks()
})

describe("the access token (adr/0094 Ek 2026-12-11 §2)", () => {
  it("is Medusa's own user token: it verifies with the shop's secret and carries its fields", () => {
    const context = verified(signAccessToken(claims(), JWT))

    expect(context).toMatchObject({
      actor_id: "user_1",
      actor_type: "user",
      auth_identity_id: "authid_1",
      auth_provider: "emailpass",
      mfa_enabled: true,
      mfa_challenge_completed_at: "2026-12-11T10:00:00.000Z",
      app_metadata: { user_id: "user_1" },
      [APP_SESSION_CLAIM]: SESSION,
    })
  })

  it("lives a quarter of an hour", () => {
    const context = verified(signAccessToken(claims(), JWT))

    expect(ACCESS_TOKEN_SECONDS).toBe(15 * 60)
    expect(Number(context?.["exp"]) - Number(context?.["iat"])).toBe(ACCESS_TOKEN_SECONDS)
  })

  it("is refused by Medusa once its quarter hour is over", () => {
    const start = Date.now()
    const token = signAccessToken(claims(), JWT)
    jest.spyOn(Date, "now").mockReturnValue(start + (ACCESS_TOKEN_SECONDS + 1) * 1000)

    expect(verified(token)).toBeFalsy()
  })

  it("is refused under another secret", () => {
    const token = signAccessToken(claims(), { secret: "another-test-only-secret-0123456789" })

    expect(verified(token)).toBeFalsy()
  })

  it("has a fresh random jti each time", () => {
    const first = verified(signAccessToken(claims(), JWT))?.["jti"]
    const second = verified(signAccessToken(claims(), JWT))?.["jti"]

    expect(typeof first).toBe("string")
    expect(first).not.toBe(second)
  })

  it("names no 2FA completion when the sign-in had none", () => {
    const context = verified(
      signAccessToken(claims({ mfaEnabled: false, mfaCompletedAt: null }), JWT)
    )

    expect(context).toMatchObject({ mfa_enabled: false, mfa_challenge_completed_at: null })
  })
})

describe("appSessionOf", () => {
  it("reads the session claim of a verified token", () => {
    expect(appSessionOf(verified(signAccessToken(claims(), JWT)))).toBe(SESSION)
  })

  it.each([
    ["no claims", null],
    ["a plain Medusa token", { actor_id: "user_1", actor_type: "user" }],
    ["a claim that is no session id", { [APP_SESSION_CLAIM]: "user_1" }],
    ["a claim that is not text", { [APP_SESSION_CLAIM]: 42 }],
  ])("names none for %s", (_label, given) => {
    expect(appSessionOf(given)).toBeNull()
  })
})

describe("the refresh token", () => {
  it("names its session and carries 256 random bits", () => {
    const token = newRefreshToken(SESSION)

    expect(token).toMatch(/^qta1\.appses_[0-9A-Za-z]+\.[0-9A-Za-z_-]{43}$/)
    expect(sessionOfRefreshToken(token)).toBe(SESSION)
    expect(newRefreshToken(SESSION)).not.toBe(token)
  })

  it.each([
    ["another prefix", `qta2.${SESSION}.${"a".repeat(43)}`],
    ["no secret", `qta1.${SESSION}`],
    ["a short secret", `qta1.${SESSION}.${"a".repeat(42)}`],
    ["an extra part", `qta1.${SESSION}.${"a".repeat(43)}.x`],
    ["a session id of another kind", `qta1.user_1.${"a".repeat(43)}`],
    ["an access token", "header.payload.signature"],
  ])("is not ours with %s", (_label, token) => {
    expect(sessionOfRefreshToken(token)).toBeNull()
  })

  it("is stored as a keyed hash: the same under the key, another under another key", () => {
    const token = newRefreshToken(SESSION)
    const hash = refreshHash(token, KEY)

    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).not.toContain(token.split(".")[2])
    expect(refreshHash(token, KEY)).toBe(hash)
    expect(refreshHash(token, OTHER_KEY)).not.toBe(hash)
    expect(refreshHash(newRefreshToken(SESSION), KEY)).not.toBe(hash)
  })

  it("keeps the session thirty days", () => {
    expect(SESSION_LIFETIME_MS).toBe(30 * 24 * 60 * 60 * 1000)
  })
})

describe("deviceLabelOf", () => {
  it.each([
    [undefined, null],
    ["   ", null],
    ["  iPhone 15  ", "iPhone 15"],
    ["Pixel\n8\u0000", "Pixel 8"],
    ["x".repeat(80), "x".repeat(60)],
    // C1 controls, bidi overrides and isolates, zero-width characters (PR #735 review I3)
    ["Pixel\u0085 8", "Pixel  8"],
    ["\u202eiPhone\u202c", "iPhone"],
    ["\u2066Tab\u2069let", "Tab let"],
    ["i\u200bPad\ufeff", "i Pad"],
    ["line\u2028break", "line break"],
    ["\u200b\u200d", null],
    // Cut in code points: an emoji at the edge is kept whole or dropped, never halved
    ["x".repeat(59) + "\u{1F600}y", "x".repeat(59) + "\u{1F600}"],
  ])("makes %j into %j", (given, expected) => {
    expect(deviceLabelOf(given)).toBe(expected)
  })
})
