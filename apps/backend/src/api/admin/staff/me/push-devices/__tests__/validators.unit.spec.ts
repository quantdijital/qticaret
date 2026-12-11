import { FCM_TOKEN } from "../../../../../../lib/staff-push/__tests__/fcm-fixtures"
import { AdminPostMyPushDevice } from "../validators"

const WEB = {
  subscription: {
    endpoint: "https://fcm.googleapis.com/fcm/send/device-1",
    expirationTime: null,
    keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) },
  },
  label: "Chrome · Mac",
}
const APP = { kind: "fcm", token: FCM_TOKEN, platform: "ios", label: "iPhone" }

const accepts = (body: unknown) => AdminPostMyPushDevice.safeParse(body).success

/** The old address a parsed body carries; an app's token has none. */
const oldEndpointOf = (body: unknown) => {
  const parsed = AdminPostMyPushDevice.safeParse(body)
  return parsed.success && "old_endpoint" in parsed.data ? parsed.data.old_endpoint : undefined
}

/**
 * The top-level issues a refusal gives the client, as Medusa's validator
 * reads them: a key nested in a union's branches never reaches it.
 */
const issuesOf = (body: unknown) => {
  const parsed = AdminPostMyPushDevice.safeParse(body)
  return parsed.success ? [] : parsed.error.issues.map(({ message, path }) => ({ message, path }))
}

describe("AdminPostMyPushDevice", () => {
  it("takes a browser's subscription as before", () => {
    expect(accepts(WEB)).toBe(true)
    expect(accepts({ ...WEB, groups: ["orders"] })).toBe(true)
  })

  it("takes a store app's FCM token on iOS or Android (adr/0094 §9)", () => {
    expect(AdminPostMyPushDevice.parse(APP)).toEqual(APP)
    expect(accepts({ ...APP, platform: "android", groups: ["orders", "stock"] })).toBe(true)
  })

  it.each([
    ["no token", { ...APP, token: undefined }],
    ["a short token", { ...APP, token: "abc" }],
    ["a token too long", { ...APP, token: "a".repeat(1025) }],
    ["an address for a token", { ...APP, token: `https://evil.example/${"a".repeat(80)}` }],
    ["another platform", { ...APP, platform: "web" }],
    ["another kind", { ...APP, kind: "apns" }],
    ["an empty label", { ...APP, label: "" }],
    ["unknown groups", { ...APP, groups: ["nope"] }],
    ["a field more", { ...APP, user_id: "user_other" }],
    ["a subscription with an app's kind", { ...WEB, kind: "fcm" }],
    ["a token with a browser's subscription", { ...WEB, token: FCM_TOKEN }],
    // A renewal is a browser subscription's only (PR #734)
    ["an app's token with an old address", { ...APP, old_endpoint: WEB.subscription.endpoint }],
  ])("refuses %s", (_name, body) => {
    expect(accepts(body)).toBe(false)
  })

  it("names the reason itself, not a union's plain refusal", () => {
    const badEndpoint = {
      ...WEB,
      subscription: { ...WEB.subscription, endpoint: "https://example.com/push" },
    }
    expect(issuesOf(badEndpoint)).toEqual([
      { message: "staff_push.endpoint_invalid", path: ["subscription", "endpoint"] },
    ])
    expect(issuesOf({ ...APP, token: "abc" })).toEqual([
      { message: "staff_push.token_invalid", path: ["token"] },
    ])
  })

  it("takes only an absent kind as a browser's subscription", () => {
    expect(accepts({ ...WEB, kind: "web" })).toBe(false)
    expect(AdminPostMyPushDevice.parse(WEB)).not.toHaveProperty("kind")
  })
})

/** The device a browser registers; `old_endpoint` names the one it renews (PR #734). */
describe("AdminPostMyPushDevice old_endpoint", () => {
  it("takes a subscription without an old address, as before", () => {
    expect(accepts(WEB)).toBe(true)
    expect(oldEndpointOf(WEB)).toBeUndefined()
  })

  it("takes the old address in its canonical form, as the subscription's", () => {
    const old = "https://updates.push.services.mozilla.com/wpush/v2/old"
    expect(oldEndpointOf({ ...WEB, old_endpoint: old })).toBe(old)
  })

  it.each([
    "https://example.com/push",
    "http://fcm.googleapis.com/fcm/send/old",
    "https://FCM.googleapis.com/fcm/send/old",
    "https://fcm.googleapis.com/fcm/send/a b",
    "https://fcm.googleapis.com\\@evil.com/x",
    "https://127.0.0.1/push",
    "",
  ])("refuses an old address that is not a push service's canonical one: %s", (old) => {
    expect(accepts({ ...WEB, old_endpoint: old })).toBe(false)
    expect(issuesOf({ ...WEB, old_endpoint: old })).toEqual([
      { message: "staff_push.endpoint_invalid", path: ["old_endpoint"] },
    ])
  })

  it("refuses an old address that is not a string", () => {
    expect(accepts({ ...WEB, old_endpoint: 42 })).toBe(false)
    expect(accepts({ ...WEB, old_endpoint: null })).toBe(false)
  })
})
