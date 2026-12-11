import { ENDPOINT_MAX, isPushEndpoint, pushServiceOf } from "../endpoint"

describe("isPushEndpoint (adr/0094 §6: only the browsers' push services)", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://web.push.apple.com/QGx1",
    "https://api.push.apple.com/3/device/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=AwYAAA",
    "https://FCM.googleapis.com/fcm/send/abc",
  ])("takes %s", (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(true)
  })

  it.each([
    // Not https
    "http://fcm.googleapis.com/fcm/send/abc",
    // Another host, a look-alike, a suffix without its dot
    "https://example.com/push",
    "https://fcm.googleapis.com.evil.example/fcm/send/abc",
    "https://evilpush.apple.com/x",
    "https://notify.windows.com.evil.example/x",
    // Inside the shop's network
    "https://127.0.0.1/push",
    "https://localhost/push",
    "https://10.0.0.5/push",
    // A port of its own
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    // Credentials in the address
    "https://user:pass@fcm.googleapis.com/fcm/send/abc",
    "not a url",
    "",
  ])("refuses %s", (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false)
  })

  it("refuses an address longer than the browsers give", () => {
    const base = "https://fcm.googleapis.com/fcm/send/"
    expect(isPushEndpoint(base + "a".repeat(ENDPOINT_MAX - base.length))).toBe(true)
    expect(isPushEndpoint(base + "a".repeat(ENDPOINT_MAX - base.length + 1))).toBe(false)
  })
})

describe("pushServiceOf", () => {
  it("names the service's host only, never the device's address", () => {
    expect(pushServiceOf("https://fcm.googleapis.com/fcm/send/secret-token")).toBe(
      "fcm.googleapis.com"
    )
    expect(pushServiceOf("nonsense")).toBe("unknown")
  })
})
