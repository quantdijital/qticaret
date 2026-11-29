import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { verificationRequestLocale } from "../../../api/http/reset-locale"
import { accountMessageLocaleOf } from "../../../lib/messaging/account-locale"
import { loadVerification } from "../loaders/account"

jest.mock("../brand", () => ({
  brandOf: jest.fn(() => Promise.resolve({ storefrontUrl: "https://shop.example" })),
}))

const container = {
  resolve: jest.fn(() => ({
    getSection: jest.fn(() => Promise.resolve({ timezone: "Europe/Istanbul" })),
  })),
}

const EXPIRES = "2026-12-01T09:30:00.000Z"

/** docs/24 E: a verification code's e-mail in the language its request named. */
describe("a verification code's language", () => {
  it("writes the request's language into the verification's metadata", () => {
    const req = {
      method: "POST",
      query: { locale: "en" },
      body: { entity_id: "a@example.com", entity_type: "email", metadata: { qt_locale: "tr" } },
    } as unknown as MedusaRequest
    const next = jest.fn() as unknown as MedusaNextFunction & jest.Mock
    verificationRequestLocale(req, {} as MedusaResponse, next)
    expect(req.body).toEqual({
      entity_id: "a@example.com",
      entity_type: "email",
      metadata: { qt_locale: "en" },
    })
    expect(next).toHaveBeenCalledWith()
  })

  it("names English for a customer's code or reset, nothing for Turkish or staff", () => {
    const english = { qt_locale: "en" }
    expect(accountMessageLocaleOf("account.verify_email", english)).toEqual({ locale: "en" })
    expect(accountMessageLocaleOf("account.password_reset", english)).toEqual({ locale: "en" })
    expect(accountMessageLocaleOf("staff.password_reset", english)).toEqual({})
    expect(accountMessageLocaleOf("account.verify_email", { qt_locale: "tr" })).toEqual({})
    expect(accountMessageLocaleOf("account.verify_email", { qt_locale: "de" })).toEqual({})
    expect(accountMessageLocaleOf("account.verify_email", null)).toEqual({})
  })

  it("links an English code to the English page, its date in English", async () => {
    const loaded = await loadVerification(container, "authid_1", {
      email: "a@example.com",
      code: "abc",
      expires_at: EXPIRES,
      locale: "en",
    })
    expect(loaded?.vars.verifyUrl).toBe("https://shop.example/en/account/verify?code=abc")
    expect(loaded?.vars.expiresAt).toContain("December 2026")
    expect(loaded?.locale).toBe("en")
  })

  it("stays Turkish without a language, or with one it does not write", async () => {
    for (const extra of [{}, { locale: "de" }]) {
      const loaded = await loadVerification(container, "authid_1", {
        email: "a@example.com",
        code: "abc",
        expires_at: EXPIRES,
        ...extra,
      })
      expect(loaded?.vars.verifyUrl).toBe("https://shop.example/hesap/dogrula?code=abc")
      expect(loaded?.vars.expiresAt).toContain("Aralık 2026")
      expect(loaded && "locale" in loaded).toBe(false)
    }
  })
})
