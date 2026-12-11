import { generateKeyPairSync } from "node:crypto"
import { STAFF_PUSH_FCM_ENV, fcmAccountFrom, fcmAccountOf } from "../fcm-account"
import { FCM_TOKEN_MAX, isFcmToken } from "../fcm-token"
import { FCM_ENV, FCM_KEY_FILE, FCM_TOKEN, base64Of } from "./fcm-fixtures"

describe("fcmAccountOf", () => {
  it("reads the account from the base64 key file", () => {
    const account = fcmAccountOf(FCM_ENV)
    expect(account).toMatchObject({
      projectId: "qt-test-project",
      clientEmail: FCM_KEY_FILE.client_email,
      keyId: FCM_KEY_FILE.private_key_id,
    })
    expect(account?.privateKey.asymmetricKeyType).toBe("rsa")
  })

  it("reads app push as off when the variable is unset or empty", () => {
    expect(fcmAccountOf({})).toBeNull()
    expect(fcmAccountOf({ STAFF_PUSH_FCM_SERVICE_ACCOUNT: "" })).toBeNull()
  })

  it.each([
    ["not base64", "{not base64}"],
    ["not JSON", Buffer.from("plain text").toString("base64")],
    ["another kind of key", base64Of({ ...FCM_KEY_FILE, type: "authorized_user" })],
    ["a project id that is no path segment", base64Of({ ...FCM_KEY_FILE, project_id: "../x" })],
    ["an address not a service account's", base64Of({ ...FCM_KEY_FILE, client_email: "a@b.com" })],
    ["no private key", base64Of({ ...FCM_KEY_FILE, private_key: "nope" })],
    [
      "a key that is not RSA",
      base64Of({
        ...FCM_KEY_FILE,
        private_key: generateKeyPairSync("ec", { namedCurve: "P-256" })
          .privateKey.export({ type: "pkcs8", format: "pem" })
          .toString(),
      }),
    ],
    ["far too long", "A".repeat(20_000)],
  ])("refuses %s", (_name, raw) => {
    expect(fcmAccountFrom(raw)).toBeNull()
  })

  it("stops the boot on a malformed value, naming no value", () => {
    const schema = STAFF_PUSH_FCM_ENV.STAFF_PUSH_FCM_SERVICE_ACCOUNT
    expect(schema.safeParse(FCM_ENV.STAFF_PUSH_FCM_SERVICE_ACCOUNT).success).toBe(true)
    expect(schema.safeParse(undefined).success).toBe(true)
    const bad = schema.safeParse("c2VjcmV0LXZhbHVl")
    expect(bad.success).toBe(false)
    expect(JSON.stringify(bad.error)).not.toContain("c2VjcmV0LXZhbHVl")
  })
})

describe("isFcmToken", () => {
  it("takes a registration token's characters within bounds", () => {
    expect(isFcmToken(FCM_TOKEN)).toBe(true)
    expect(isFcmToken("a".repeat(FCM_TOKEN_MAX))).toBe(true)
  })

  it.each([
    ["too short", "abc:def"],
    ["too long", "a".repeat(FCM_TOKEN_MAX + 1)],
    ["an address", `https://fcm.googleapis.com/fcm/send/${"a".repeat(80)}`],
    ["whitespace", `${"a".repeat(80)} ${"b".repeat(10)}`],
    ["a control character", `${"a".repeat(80)}\n`],
  ])("refuses %s", (_name, value) => {
    expect(isFcmToken(value)).toBe(false)
  })
})
