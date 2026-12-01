import { describe, expect, it } from "vitest"
import { leadFormOf } from "../contact-lead"

const t = (key: string) => `[${key}]`

/** The contact section's lead form (2026-12-01). */
describe("leadFormOf", () => {
  it("gives none for a plain contact form, absent or off the list", () => {
    expect(leadFormOf({}, t)).toBeUndefined()
    expect(leadFormOf({ purpose: "contact" }, t)).toBeUndefined()
    expect(leadFormOf({ purpose: "sale" as never }, t)).toBeUndefined()
  })

  it("asks a demo's size and platform in words, no services", () => {
    const lead = leadFormOf({ purpose: "demo", services: ["Kurulum"] }, t)
    expect(lead?.purpose).toBe("demo")
    expect(lead?.services).toEqual([])
    expect(lead?.monthlyOrders.map((band) => band.value)).toEqual([
      "0-100",
      "100-1000",
      "1000-10000",
      "10000+",
    ])
    expect(lead?.platforms[0]).toEqual({ value: "none", label: "[contact.lead.platforms.none]" })
  })

  it("gives a quote the shop's services", () => {
    expect(leadFormOf({ purpose: "quote", services: ["Kurulum", ""] }, t)?.services).toEqual([
      "Kurulum",
    ])
    expect(leadFormOf({ purpose: "quote" }, t)?.services).toEqual([])
  })
})
