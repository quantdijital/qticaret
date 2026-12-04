import { CREDENTIAL_PROVIDERS } from "../../../../modules/integration-credentials/providers"
import { planSave } from "../../../../modules/integration-credentials/rules"
import { wooCommerceCredentialsOf, wooCommerceFakeOrigin, wooCommerceSiteUrl } from "../credentials"

const key = `ck_${"a1b2c3d4e5".repeat(4)}`
const secret = `cs_${"f6e7d8c9b0".repeat(4)}`

describe("WooCommerce account (adr/0042)", () => {
  it("keeps a site address as its https origin and sub-path", () => {
    expect(wooCommerceSiteUrl(" https://Shop.Example.com/ ")).toBe("https://shop.example.com")
    expect(wooCommerceSiteUrl("https://example.com/magaza/")).toBe("https://example.com/magaza")
    expect(wooCommerceSiteUrl("https://example.com/wp-admin/admin.php?page=wc-settings")).toBe(
      "https://example.com"
    )
    expect(wooCommerceSiteUrl("https://example.com/shop/wp-json/wc/v3/")).toBe(
      "https://example.com/shop"
    )
    expect(wooCommerceSiteUrl("https://example.com/?p=1#top")).toBe("https://example.com")
    // A Turkish name in its IDNA form, and a second-level public suffix
    expect(wooCommerceSiteUrl("https://bıçak.com.tr")).toBe("https://xn--bak-2la38a.com.tr")
    expect(wooCommerceSiteUrl("https://www.magaza.com.tr")).toBe("https://www.magaza.com.tr")
  })

  it.each([
    "http://example.com",
    "https://user:pass@example.com",
    "https://example.com:8443",
    "javascript:alert(1)",
    "//example.com",
    "example.com",
    "https://example.com/a b",
    "https://example.com/%00",
    // M1: no IP literal, single-label or private name; Docker's DNS answers `postgres`
    "https://postgres",
    "https://redis/",
    "https://127.0.0.1",
    "https://10.0.0.8/shop",
    "https://[::1]",
    "https://2130706433",
    "https://db.internal",
    "https://nas.local",
    "https://router.lan",
    "https://example.123",
    "https://example.com.",
  ])("refuses %s", (value) => {
    expect(wooCommerceSiteUrl(value)).toBeNull()
  })

  it("stores the normalised address and refuses anything else under an i18n key", () => {
    const { settings } = CREDENTIAL_PROVIDERS.woocommerce
    expect(settings.parse({ site_url: "https://example.com/" })).toEqual({
      site_url: "https://example.com",
    })
    const refused = settings.safeParse({ site_url: "http://example.com" })
    expect(refused.success).toBe(false)
    expect(refused.error?.issues[0]?.message).toBe("woocommerce.site_url_invalid")
  })

  it("asks for the key and secret again when the address changes", () => {
    const row = { settings: { site_url: "https://old.example.com" }, verification: null }
    const stored = { consumer_key: key, consumer_secret: secret }
    expect(() =>
      planSave(
        "woocommerce",
        { settings: { site_url: "https://new.example.com" } },
        row as never,
        stored
      )
    ).toThrow()
    const same = planSave(
      "woocommerce",
      { settings: { site_url: "https://old.example.com/" } },
      row as never,
      stored
    )
    expect(same.settings).toEqual({ site_url: "https://old.example.com" })
  })

  it("refuses a key that is not WooCommerce's (a colon would move Basic auth's split)", () => {
    const fields = CREDENTIAL_PROVIDERS.woocommerce.secretFields
    expect(fields.consumer_key.safeParse(key).success).toBe(true)
    expect(fields.consumer_key.safeParse("ck_abc:def0123456789012345").success).toBe(false)
    expect(fields.consumer_secret.safeParse(key).success).toBe(false)
    expect(
      wooCommerceCredentialsOf({
        settings: { site_url: "https://example.com" },
        secrets: { consumer_key: key, consumer_secret: secret },
      })
    ).toEqual({ siteUrl: "https://example.com", consumerKey: key, consumerSecret: secret })
    expect(
      wooCommerceCredentialsOf({
        settings: { site_url: "http://example.com" },
        secrets: { consumer_key: key, consumer_secret: secret },
      })
    ).toBeNull()
  })

  it("reaches a fake site on a developer's machine and in tests only", () => {
    const url = "http://127.0.0.1:9115/"
    expect(wooCommerceFakeOrigin({ NODE_ENV: "test", WOOCOMMERCE_BASE_URL: url })).toBe(
      "http://127.0.0.1:9115"
    )
    expect(
      wooCommerceFakeOrigin({ NODE_ENV: "production", WOOCOMMERCE_BASE_URL: url })
    ).toBeUndefined()
  })
})
