import { EnvValidationError, parseEnv } from "../../env"
import { checkShopDomainsEnv, registeredDomain, shopDomainsOf } from "../domain-env"

const issuesOf = (env: {
  NODE_ENV: string
  PLATFORM_DOMAIN: string
  STOREFRONT_DOMAIN?: string
}) => {
  const issues: string[] = []
  checkShopDomainsEnv(env, (path, message) => {
    issues.push(`${path}: ${message}`)
  })
  return issues
}

describe("the platform's two domains (adr/0091 addendum 2026-12-02 §1)", () => {
  it("takes a storefront domain apart from the platform's, or none", () => {
    expect(issuesOf({ NODE_ENV: "production", PLATFORM_DOMAIN: "example.com" })).toEqual([])
    expect(
      issuesOf({
        NODE_ENV: "production",
        PLATFORM_DOMAIN: "example.com",
        STOREFRONT_DOMAIN: "example.net",
      })
    ).toEqual([])
  })

  it.each([
    ["example.com", "example.com"],
    ["example.com", "magazalar.example.com"],
    ["platform.example.com", "example.com"],
  ])("refuses %s with the storefront domain %s: not apart", (platform, storefront) => {
    expect(
      issuesOf({
        NODE_ENV: "development",
        PLATFORM_DOMAIN: platform,
        STOREFRONT_DOMAIN: storefront,
      })
    ).toEqual([
      "STOREFRONT_DOMAIN: must be apart from PLATFORM_DOMAIN (not the same, neither under the other)",
    ])
  })

  it.each([
    ["ticaret.example.com", "vitrin.example.com"],
    ["ticaret.example.com.tr", "vitrin.example.com.tr"],
  ])("refuses siblings under one registered domain: %s and %s", (platform, storefront) => {
    expect(
      issuesOf({ NODE_ENV: "production", PLATFORM_DOMAIN: platform, STOREFRONT_DOMAIN: storefront })
    ).toEqual([
      "STOREFRONT_DOMAIN: must be a registered domain of its own, apart from PLATFORM_DOMAIN's",
    ])
  })

  it("reads the registered domain, a country's second level included", () => {
    expect(registeredDomain("a.b.example.com")).toBe("example.com")
    expect(registeredDomain("a.example.com.tr")).toBe("example.com.tr")
    expect(registeredDomain("a.example.tr")).toBe("example.tr")
    expect(registeredDomain("localhost")).toBe("localhost")
  })

  it("keeps a sibling name apart (no false match on a shared ending)", () => {
    expect(
      issuesOf({
        NODE_ENV: "development",
        PLATFORM_DOMAIN: "example.com",
        STOREFRONT_DOMAIN: "anotherexample.com",
      })
    ).toEqual([])
  })

  it("wants public names once deployed, local ones on this machine", () => {
    expect(
      issuesOf({
        NODE_ENV: "production",
        PLATFORM_DOMAIN: "example.com",
        STOREFRONT_DOMAIN: "storefront.example",
      })
    ).toEqual([
      "STOREFRONT_DOMAIN: must not be a local or reserved name outside development and test",
    ])
    expect(
      issuesOf({
        NODE_ENV: "development",
        PLATFORM_DOMAIN: "platform.example",
        STOREFRONT_DOMAIN: "storefront.example",
      })
    ).toEqual([])
  })

  it("is read and checked at boot", () => {
    const env = {
      NODE_ENV: "development",
      DATABASE_URL: "postgres://postgres:pw@localhost:55432/qticaret_cp",
      ADMIN_CORS: "http://localhost:5174",
      AUTH_CORS: "http://localhost:5174",
      JWT_SECRET: "j".repeat(32),
      COOKIE_SECRET: "c".repeat(32),
      CP_HASH_KEY: "a".repeat(64),
      AUTH_MFA_ENCRYPTION_KEY: "b".repeat(64),
      CP_PANEL_URL: "http://localhost:5174",
      CP_MASTER_KEY: "d".repeat(64),
      CP_ESCROW_RECIPIENTS: "age13m66sfqm8l0gwzka9arej9334jfutmy3ael4cjkdukdzw8uedseq6s0qv8",
      PLATFORM_DOMAIN: "platform.example",
    }

    expect(shopDomainsOf(parseEnv(env))).toEqual({
      platformDomain: "platform.example",
      storefrontDomain: undefined,
    })
    expect(shopDomainsOf(parseEnv({ ...env, STOREFRONT_DOMAIN: "storefront.example" }))).toEqual({
      platformDomain: "platform.example",
      storefrontDomain: "storefront.example",
    })
    expect(() => parseEnv({ ...env, STOREFRONT_DOMAIN: "x.platform.example" })).toThrow(
      EnvValidationError
    )
    expect(() => parseEnv({ ...env, STOREFRONT_DOMAIN: "https://x.example" })).toThrow(
      EnvValidationError
    )
  })
})
