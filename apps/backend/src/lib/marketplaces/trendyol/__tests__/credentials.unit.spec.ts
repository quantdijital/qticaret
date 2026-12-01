import { fakeSecret } from "@qticaret/testing"
import {
  CREDENTIAL_PROVIDERS,
  isCredentialProvider,
} from "../../../../modules/integration-credentials/providers"
import { marketplaceFlagOf } from "../../../../modules/integration-credentials/providers-marketplace"
import { planSave } from "../../../../modules/integration-credentials/rules"
import {
  MARKETPLACES_TRENDYOL,
  featureDefinition,
} from "../../../../modules/platform-settings/features"
import { CHECK_FIELDS } from "../../../integrations/account-check"
import { basicAuth, trendyolCredentialsOf, trendyolUserAgent } from "../credentials"

const reasonOf = (run: () => unknown): unknown => {
  try {
    run()
  } catch (error) {
    const fields = error as { safeMessage?: unknown; field?: unknown }
    return { key: fields.safeMessage, field: fields.field }
  }
  return "no error"
}

describe("Trendyol account (adr/0092 §6, §7)", () => {
  const provider = CREDENTIAL_PROVIDERS.trendyol
  // Fresh per run: no fixed secret in the repo, fake or not (docs/04)
  const secrets = { api_key: fakeSecret(), api_secret: fakeSecret() }

  it("is a provider the accounts routes take, behind its package flag (off by default)", () => {
    expect(isCredentialProvider("trendyol")).toBe(true)
    expect(marketplaceFlagOf("trendyol")).toBe(MARKETPLACES_TRENDYOL)
    expect(marketplaceFlagOf("paytr")).toBeUndefined()
    expect(marketplaceFlagOf("__proto__")).toBeUndefined()
    expect(featureDefinition(MARKETPLACES_TRENDYOL)).toMatchObject({
      default: false,
      owner: "platform",
    })
    expect(CHECK_FIELDS.trendyol).toEqual({
      merchant_invalid: "settings.seller_id",
      secret_invalid: "secrets.api_secret",
    })
  })

  it("takes a seller number of digits and a mode, nothing else", () => {
    expect(provider.settings.safeParse({ seller_id: " 123456 ", test_mode: false })).toMatchObject({
      success: true,
      data: { seller_id: "123456", test_mode: false },
    })
    for (const settings of [
      { seller_id: "12a", test_mode: false },
      { seller_id: "", test_mode: false },
      { seller_id: "1234567890123456", test_mode: false },
      { seller_id: "1", test_mode: "yes" },
      { seller_id: "1", test_mode: false, base_url: "https://attacker.invalid" },
      { seller_id: "1", test_mode: false, integrator: "Other" },
    ]) {
      expect(provider.settings.safeParse(settings).success).toBe(false)
    }
  })

  it("takes printable secrets of 8 to 128 characters", () => {
    expect(provider.secret.safeParse(secrets.api_key).success).toBe(true)
    for (const value of ["short", "has space inside", "x".repeat(129), "satır\nsonu"]) {
      expect(provider.secret.safeParse(value).success).toBe(false)
    }
  })

  it("asks for both secrets on a first save and again for another seller or mode", () => {
    expect(
      reasonOf(() =>
        planSave("trendyol", { settings: { seller_id: "100", test_mode: false } }, undefined, null)
      )
    ).toEqual({ key: "integration_credentials.secrets_required", field: "secrets.api_key" })

    const row = {
      settings: { seller_id: "100", test_mode: false },
      verification: "verified" as const,
    }
    for (const settings of [
      { seller_id: "200", test_mode: false },
      { seller_id: "100", test_mode: true },
    ]) {
      expect(reasonOf(() => planSave("trendyol", { settings }, row, secrets))).toMatchObject({
        key: "integration_credentials.secrets_required",
      })
    }
  })

  it("reads the stored account, and nothing from a broken one", () => {
    const settings = { seller_id: "100", test_mode: true }

    expect(trendyolCredentialsOf({ settings, secrets })).toEqual({
      sellerId: "100",
      apiKey: secrets.api_key,
      apiSecret: secrets.api_secret,
      testMode: true,
    })
    expect(trendyolCredentialsOf(null)).toBeNull()
    expect(trendyolCredentialsOf({ settings: { seller_id: "1x" }, secrets })).toBeNull()
    expect(trendyolCredentialsOf({ settings, secrets: { api_key: "k" } })).toBeNull()
  })

  it("refuses a colon in the API key, Basic auth's separator; the secret may hold one", () => {
    const settings = { seller_id: "100", test_mode: false }
    const plan = (given: Record<string, string>) =>
      reasonOf(() => planSave("trendyol", { settings, secrets: given }, undefined, null))

    expect(plan({ api_key: "abcd:efgh1234", api_secret: secrets.api_secret })).toEqual({
      key: "integration_credentials.secret_invalid",
      field: "secrets.api_key",
    })
    expect(plan({ api_key: secrets.api_key, api_secret: "abcd:efgh1234" })).toBe("no error")
    expect(plan({ api_key: "short", api_secret: secrets.api_secret })).toMatchObject({
      field: "secrets.api_key",
    })
  })

  it("words the User-Agent and Basic auth as Trendyol reads them", () => {
    expect(trendyolUserAgent("100")).toBe("100 - SelfIntegration")
    expect(trendyolUserAgent("100", "QTicaret")).toBe("100 - QTicaret")
    expect(trendyolUserAgent("100", "x\r\nX-Evil: 1")).toBe("100 - SelfIntegration")
    expect(basicAuth({ apiKey: "a", apiSecret: "b" })).toBe(
      `Basic ${Buffer.from("a:b").toString("base64")}`
    )
  })
})
