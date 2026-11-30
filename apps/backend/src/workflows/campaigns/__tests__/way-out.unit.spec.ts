import { hasUnsubscribePage } from "../../../lib/messaging/unsubscribe"
import { channelBlocker } from "../lifecycle"

/**
 * Security review (PR #572, BİLGİ 5): with no storefront host and no
 * public backend, a marketing e-mail's way out would be `#`: no campaign
 * starts, and a running one stops at its next turn (`dispatch`).
 */

const brand = { storefrontUrl: null as string | null }

jest.mock("../../messaging/brand", () => ({
  brandOf: () => Promise.resolve(brand),
}))
jest.mock("../../../lib/messaging/email/shop-transport", () => ({
  shopSmtpAccount: () => Promise.resolve({ host: "smtp.example" }),
}))

describe("a marketing e-mail's way out", () => {
  it("needs the storefront's page or the backend's", () => {
    expect(hasUnsubscribePage(null, null)).toBe(false)
    expect(hasUnsubscribePage(null, undefined)).toBe(false)
    expect(hasUnsubscribePage("https://magaza.example", null)).toBe(true)
    expect(hasUnsubscribePage(null, "https://api.magaza.example")).toBe(true)
  })

  it("blocks an e-mail campaign while it would lead nowhere", async () => {
    const backend = process.env["BACKEND_URL"]
    delete process.env["BACKEND_URL"]
    try {
      brand.storefrontUrl = null
      expect(await channelBlocker({ resolve: jest.fn() } as never, "email")).toBe(
        "campaigns.unsubscribe_missing"
      )
      brand.storefrontUrl = "https://magaza.example"
      expect(await channelBlocker({ resolve: jest.fn() } as never, "email")).toBeNull()
    } finally {
      if (backend !== undefined) {
        process.env["BACKEND_URL"] = backend
      }
    }
  })
})
