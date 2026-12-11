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
  ])("refuses %s", (_name, body) => {
    expect(accepts(body)).toBe(false)
  })
})
