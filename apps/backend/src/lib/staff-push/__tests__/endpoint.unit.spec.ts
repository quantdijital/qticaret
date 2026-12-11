import { ENDPOINT_MAX, isPushEndpoint, pushEndpointOf, pushServiceOf } from "../endpoint"

describe("isPushEndpoint (adr/0094 §6: only the browsers' push services)", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://web.push.apple.com/QGx1",
    "https://api.push.apple.com/3/device/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=AwYAAA%2bBB",
  ])("takes %s", (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(true)
    expect(pushEndpointOf(endpoint)).toBe(endpoint)
  })

  // Security review B1 (PR #731): the WHATWG parser checks, web-push sends with
  // the legacy `url.parse`; only a form both read the same way is taken
  it.each([
    ["a tab in the host", "https://fcm.googleapis.com\t.evil.com/fcm/send/abc"],
    ["a tab in the path", "https://fcm.googleapis.com/fcm/send/a\tb"],
    ["a line feed", "https://fcm.googleapis.com\n.evil.com/fcm/send/abc"],
    ["a carriage return", "https://fcm.googleapis.com\r.evil.com/fcm/send/abc"],
    ["a space", "https://fcm.googleapis.com /fcm/send/abc"],
    ["leading whitespace", " https://fcm.googleapis.com/fcm/send/abc"],
    ["a backslash", "https://evil.com\\@fcm.googleapis.com/fcm/send/abc"],
    ["userinfo", "https://evil.com@fcm.googleapis.com/fcm/send/abc"],
    ["empty userinfo", "https://@fcm.googleapis.com/fcm/send/abc"],
    ["a port", "https://fcm.googleapis.com:8443/fcm/send/abc"],
    ["the default port spelt out", "https://fcm.googleapis.com:443/fcm/send/abc"],
    ["an IPv4 literal", "https://142.250.0.1/fcm/send/abc"],
    ["an IPv6 literal", "https://[::1]/fcm/send/abc"],
    ["a percent in the host", "https://fcm%2egoogleapis.com/fcm/send/abc"],
    ["the suffix trick", "https://fcm.googleapis.com.evil.com/fcm/send/abc"],
    ["a trailing dot", "https://fcm.googleapis.com./fcm/send/abc"],
    // WHATWG lower-cases the host: not the canonical form, so refused
    ["an upper-case host", "https://FCM.googleapis.com/fcm/send/abc"],
    ["a path WHATWG rewrites", "https://fcm.googleapis.com/fcm/../send/abc"],
  ])("refuses %s", (_, endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false)
    expect(pushEndpointOf(endpoint)).toBeNull()
  })

  it("gives back exactly the WHATWG form it took", () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/abc:def"
    expect(pushEndpointOf(endpoint)).toBe(new URL(endpoint).href)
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
