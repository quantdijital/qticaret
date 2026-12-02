import { describe, expect, it } from "vitest"
import en from "@/locales/en.json"
import tr from "@/locales/tr.json"
import { n11FormSchema, n11FormValues, n11SaveBody, n11SecretsRequired } from "./account-n11"
import type { N11Account } from "./account-n11"

describe("the N11 account form", () => {
  const listing = { shipment_template: "Standart Kargo", preparing_days: "2" }
  const stored = {
    provider: "n11",
    state: "connected",
    settings: { shipment_template: "Standart Kargo", preparing_days: 2 },
    secrets: { app_key: true, app_secret: true },
    secrets_version: 1,
    verified_at: null,
    updated_at: null,
  } satisfies N11Account

  it("asks for both secrets on the first save only", () => {
    expect(n11SecretsRequired(undefined)).toBe(true)
    expect(n11SecretsRequired(stored)).toBe(false)
    expect(
      n11FormSchema(undefined).safeParse({ app_key: "", app_secret: "", ...listing }).success
    ).toBe(false)
    expect(
      n11FormSchema(stored).safeParse({ app_key: "", app_secret: "", ...listing }).success
    ).toBe(true)
  })

  it("refuses a short or spaced secret", () => {
    const schema = n11FormSchema(undefined)
    expect(
      schema.safeParse({ app_key: "short", app_secret: "long-enough-secret", ...listing }).success
    ).toBe(false)
    expect(
      schema.safeParse({ app_key: "has a space", app_secret: "long-enough-secret", ...listing })
        .success
    ).toBe(false)
    expect(
      schema.safeParse({ app_key: "long-enough-key", app_secret: "long-enough-secret", ...listing })
        .success
    ).toBe(true)
  })

  it("sends only the secrets typed, and the listing settings", () => {
    const settings = { shipment_template: "Standart Kargo", preparing_days: 2 }
    expect(n11SaveBody({ app_key: "", app_secret: "", ...listing })).toEqual({ settings })
    expect(n11SaveBody({ app_key: "long-enough-key", app_secret: "", ...listing })).toEqual({
      settings,
      secrets: { app_key: "long-enough-key" },
    })
  })

  it("asks for the shipment template and 1 to 30 days; starts from the stored ones", () => {
    const schema = n11FormSchema(stored)
    const ok = { app_key: "", app_secret: "", ...listing }
    expect(schema.safeParse({ ...ok, shipment_template: " " }).success).toBe(false)
    expect(schema.safeParse({ ...ok, shipment_template: "x".repeat(101) }).success).toBe(false)
    expect(schema.safeParse({ ...ok, preparing_days: "0" }).success).toBe(false)
    expect(schema.safeParse({ ...ok, preparing_days: "31" }).success).toBe(false)
    expect(schema.safeParse({ ...ok, preparing_days: "1.5" }).success).toBe(false)
    expect(schema.safeParse(ok).success).toBe(true)
    expect(n11FormValues(stored)).toMatchObject(listing)
    expect(n11FormValues(undefined)).toMatchObject({ shipment_template: "", preparing_days: "3" })
  })

  it("has N11's texts in both languages, with no Trendyol word left", () => {
    for (const locale of [tr, en]) {
      const texts = JSON.stringify(locale.marketplaces.n11)
      expect(texts).not.toMatch(/Trendyol/)
      expect(Object.keys(locale.marketplaces.n11).sort()).toEqual(
        Object.keys(locale.marketplaces.trendyol).sort()
      )
      expect(locale.marketplaces.n11.account.appKey).toBeTruthy()
    }
  })
})
