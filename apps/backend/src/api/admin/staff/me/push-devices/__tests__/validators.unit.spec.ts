import { AdminPostMyPushDevice } from "../validators"

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/new"
const body = (over: Record<string, unknown> = {}) => ({
  subscription: {
    endpoint: ENDPOINT,
    expirationTime: null,
    keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) },
  },
  label: "Android · Chrome",
  ...over,
})

/** The device a browser registers; `old_endpoint` names the one it renews (PR #734). */
describe("AdminPostMyPushDevice", () => {
  it("takes a subscription without an old address, as before", () => {
    const parsed = AdminPostMyPushDevice.safeParse(body())
    expect(parsed.success).toBe(true)
    expect(parsed.data?.old_endpoint).toBeUndefined()
  })

  it("takes the old address in its canonical form, as the subscription's", () => {
    const parsed = AdminPostMyPushDevice.safeParse(
      body({ old_endpoint: "https://updates.push.services.mozilla.com/wpush/v2/old" })
    )
    expect(parsed.success).toBe(true)
    expect(parsed.data?.old_endpoint).toBe("https://updates.push.services.mozilla.com/wpush/v2/old")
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
    const parsed = AdminPostMyPushDevice.safeParse(body({ old_endpoint: old }))
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.message).toBe("staff_push.endpoint_invalid")
  })

  it("refuses an old address that is not a string", () => {
    expect(AdminPostMyPushDevice.safeParse(body({ old_endpoint: 42 })).success).toBe(false)
    expect(AdminPostMyPushDevice.safeParse(body({ old_endpoint: null })).success).toBe(false)
  })
})
