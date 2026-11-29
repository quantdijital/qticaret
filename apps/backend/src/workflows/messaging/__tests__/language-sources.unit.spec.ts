import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { metadataWithLocale, resetRequestLocale } from "../../../api/http/reset-locale"
import { emailLinkUrl } from "../../../lib/messaging/links"
import { loadPasswordReset } from "../loaders/account"

jest.mock("../brand", () => ({
  brandOf: jest.fn(() => Promise.resolve({ storefrontUrl: "https://shop.example" })),
}))

const container = { resolve: jest.fn() }

const run = (query: Record<string, unknown>, body: unknown, method = "POST") => {
  const req = { method, query, body } as unknown as MedusaRequest
  const next = jest.fn() as unknown as MedusaNextFunction & jest.Mock
  resetRequestLocale(req, {} as MedusaResponse, next)
  return { body: req.body, next }
}

/** docs/24 E3: the reset request's language, as the server writes it. */
describe("a reset request's language", () => {
  it("writes an English request's language into the event's metadata", () => {
    const { body, next } = run({ locale: "en" }, { identifier: "a@example.com" })
    expect(body).toEqual({ identifier: "a@example.com", metadata: { qt_locale: "en" } })
    expect(next).toHaveBeenCalledWith()
  })

  it("leaves a Turkish request as Medusa's default, and drops a client's own key", () => {
    expect(run({}, { identifier: "a" }).body).toEqual({ identifier: "a", metadata: {} })
    expect(
      run({ locale: "tr" }, { identifier: "a", metadata: { qt_locale: "en", x: 1 } }).body
    ).toEqual({ identifier: "a", metadata: { x: 1 } })
  })

  it("refuses a language the storefront does not speak", () => {
    const { next } = run({ locale: "de" }, { identifier: "a" })
    const [error] = (next as jest.Mock).mock.calls[0] as [Error]
    expect(error.message).toContain("translation.locale_invalid")
  })

  it("leaves other methods and a metadata that is no object to Medusa", () => {
    expect(run({ locale: "de" }, { identifier: "a" }, "GET").next).toHaveBeenCalledWith()
    expect(metadataWithLocale("text", "en")).toBe("text")
  })
})

describe("a reset e-mail's language", () => {
  it("links an English request to the English page and writes it in English", async () => {
    const loaded = await loadPasswordReset(container, "x", {
      email: "a@example.com",
      token: "tok",
      locale: "en",
    })
    expect(loaded?.vars.resetUrl).toBe(
      "https://shop.example/en/account/reset#token=tok&email=a%40example.com"
    )
    expect(loaded?.locale).toBe("en")
  })

  it("stays Turkish without a language, or with one it does not write", async () => {
    for (const extra of [{}, { locale: "de" }]) {
      const loaded = await loadPasswordReset(container, "x", {
        email: "a@example.com",
        token: "tok",
        ...extra,
      })
      expect(loaded?.vars.resetUrl).toBe(
        "https://shop.example/hesap/sifre-yenile#token=tok&email=a%40example.com"
      )
      expect(loaded && "locale" in loaded).toBe(false)
    }
  })
})

describe("a stock alert's confirmation link", () => {
  it("opens the English page for an English alert, the Turkish one otherwise", () => {
    expect(emailLinkUrl("stock_alert", "t1", "https://shop.example", null, "en")).toBe(
      "https://shop.example/en/stock-alert/confirm?t=t1"
    )
    expect(emailLinkUrl("stock_alert", "t1", "https://shop.example", null)).toBe(
      "https://shop.example/stok-bildirimi/onay?t=t1"
    )
    // A page with no English twin opens in Turkish
    expect(emailLinkUrl("consent", "t1", "https://shop.example", null, "en")).toBe(
      "https://shop.example/abonelik/onay?t=t1"
    )
  })
})
