import { describe, expect, it } from "vitest"
import {
  CLIENT_IP_HEADERS,
  UNKNOWN_VISITOR,
  signClientIp,
  signedVisitorHeaders,
  visitorIp,
} from "../visitor"

describe("signClientIp", () => {
  it("matches the backend's signature (the same fixed vector as client-ip.unit.spec.ts)", () => {
    expect(signClientIp("k".repeat(32), "198.51.100.4", 1_700_000_000)).toBe(
      "3df4a55af2bdea5b476cafcfe1972d40a7c98648dd41d903c5f0563f5a19a828"
    )
  })
})

describe("visitorIp", () => {
  const headers = (values: Record<string, string>) => new Headers(values)

  it("takes the right-most forwarded address, past the trusted proxies", () => {
    const forwarded = headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9, 10.0.0.2" })
    expect(visitorIp(forwarded)).toBe("10.0.0.2")
    expect(visitorIp(forwarded, 1)).toBe("203.0.113.9")
  })

  it("reads an IPv4-mapped address as IPv4 and refuses what is not an address", () => {
    expect(visitorIp(headers({ "x-forwarded-for": "::ffff:203.0.113.9" }))).toBe("203.0.113.9")
    expect(visitorIp(headers({ "x-forwarded-for": "unknown" }))).toBeNull()
    expect(visitorIp(headers({}))).toBeNull()
    // A header the client writes itself is never the address
    expect(visitorIp(headers({ "x-real-ip": "2001:db8::7" }))).toBeNull()
    // A chain shorter than the proxies stated: no address rather than the client's word
    expect(visitorIp(headers({ "x-forwarded-for": "6.6.6.6" }), 1)).toBeNull()
  })
})

describe("visitorIp behind the platform's nginx (hops 0)", () => {
  // nginx writes X-Forwarded-For as $remote_addr alone (proxy-common.conf):
  // the exact form production sends, whatever the visitor sent before it
  it("reads the one address nginx wrote", () => {
    expect(visitorIp(new Headers({ "x-forwarded-for": "203.0.113.9" }), 0)).toBe("203.0.113.9")
    expect(visitorIp(new Headers({ "x-forwarded-for": "2001:db8::7" }), 0)).toBe("2001:db8::7")
  })

  it("two visitors are two addresses, never the shared 'unknown'", () => {
    const one = visitorIp(new Headers({ "x-forwarded-for": "198.51.100.4" }), 0)
    const two = visitorIp(new Headers({ "x-forwarded-for": "198.51.100.5" }), 0)
    expect(one).toBe("198.51.100.4")
    expect(two).toBe("198.51.100.5")
    expect(signedVisitorHeaders("k".repeat(32), one)[CLIENT_IP_HEADERS.ip]).toBe("198.51.100.4")
  })

  it("the old setting (1) reads nothing from that form: every shopper would be 'unknown'", () => {
    expect(visitorIp(new Headers({ "x-forwarded-for": "203.0.113.9" }), 1)).toBeNull()
  })
})

describe("signedVisitorHeaders", () => {
  it("signs the address with the time, or sends nothing without a secret", () => {
    const signed = signedVisitorHeaders("s".repeat(32), "203.0.113.9", 1_700_000_000)
    expect(signed[CLIENT_IP_HEADERS.ip]).toBe("203.0.113.9")
    expect(signed[CLIENT_IP_HEADERS.time]).toBe("1700000000")
    expect(signed[CLIENT_IP_HEADERS.signature]).toMatch(/^[0-9a-f]{64}$/)
    expect(signedVisitorHeaders(undefined, "203.0.113.9")).toEqual({})
    expect(signedVisitorHeaders(undefined, null)).toEqual({})
  })

  it("signs 'unknown' when the address could not be read (adr/0076 Ek D5)", () => {
    const signed = signedVisitorHeaders("k".repeat(32), null, 1_700_000_000)
    expect(signed).toEqual({
      [CLIENT_IP_HEADERS.ip]: UNKNOWN_VISITOR,
      [CLIENT_IP_HEADERS.time]: "1700000000",
      // The same fixed vector as the backend's client-ip.unit.spec.ts
      [CLIENT_IP_HEADERS.signature]:
        "4bf1244f97699c7007af4d0e714f8b01d9a1da5023aa44d6a40ba39e99a4cfe7",
    })
  })
})
