import { ENDPOINT_MAX, pushEndpointOf, pushServiceOf } from "../endpoint"

// The shop's apps/backend/src/lib/staff-push/__tests__/endpoint.unit.spec.ts, the same cases
describe("pushEndpointOf (adr/0094 Ek 2026-12-11: only the browsers' push services)", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://web.push.apple.com/QGx1",
    "https://api.push.apple.com/3/device/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=AwYAAA%2bBB",
  ])("takes %s", (endpoint) => {
    expect(pushEndpointOf(endpoint)).toBe(endpoint)
  })

  it.each([
    ["a tab in the host", "https://fcm.googleapis.com\t.evil.com/fcm/send/abc"],
    ["a line feed", "https://fcm.googleapis.com\n.evil.com/fcm/send/abc"],
    ["a space", "https://fcm.googleapis.com /fcm/send/abc"],
    ["leading whitespace", " https://fcm.googleapis.com/fcm/send/abc"],
    ["a backslash", "https://evil.com\\@fcm.googleapis.com/fcm/send/abc"],
    ["userinfo", "https://evil.com@fcm.googleapis.com/fcm/send/abc"],
    ["a port", "https://fcm.googleapis.com:8443/fcm/send/abc"],
    ["the default port spelt out", "https://fcm.googleapis.com:443/fcm/send/abc"],
    ["an IPv4 literal", "https://142.250.0.1/fcm/send/abc"],
    ["an IPv6 literal", "https://[::1]/fcm/send/abc"],
    ["a percent in the host", "https://fcm%2egoogleapis.com/fcm/send/abc"],
    ["the suffix trick", "https://fcm.googleapis.com.evil.com/fcm/send/abc"],
    ["a trailing dot", "https://fcm.googleapis.com./fcm/send/abc"],
    ["an upper-case host", "https://FCM.googleapis.com/fcm/send/abc"],
    ["a path WHATWG rewrites", "https://fcm.googleapis.com/fcm/../send/abc"],
    ["plain http", "http://fcm.googleapis.com/fcm/send/abc"],
    ["another host", "https://example.com/push"],
    ["a suffix without its dot", "https://evilpush.apple.com/x"],
    ["the platform's network", "https://control-plane/push"],
    ["localhost", "https://localhost/push"],
    ["not a URL", "not a url"],
    ["nothing", ""],
  ])("refuses %s", (_, endpoint) => {
    expect(pushEndpointOf(endpoint)).toBeNull()
  })

  it("refuses an address longer than the browsers give", () => {
    const base = "https://fcm.googleapis.com/fcm/send/"
    expect(pushEndpointOf(base + "a".repeat(ENDPOINT_MAX - base.length))).not.toBeNull()
    expect(pushEndpointOf(base + "a".repeat(ENDPOINT_MAX - base.length + 1))).toBeNull()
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
