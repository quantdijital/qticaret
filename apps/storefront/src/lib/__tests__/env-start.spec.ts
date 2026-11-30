import { describe, expect, it, vi } from "vitest"
import { checkStorefrontEnvAtStart } from "../env-start"

const PRODUCTION = {
  NODE_ENV: "production",
  MEDUSA_BACKEND_URL: "http://qt-s482913-shared:9000",
  STOREFRONT_ORIGIN: "https://482913.shop.ornek.com",
  STOREFRONT_PUBLISHABLE_KEY: `pk_${"a".repeat(16)}`,
  STOREFRONT_IP_SECRET: "x".repeat(32),
  STOREFRONT_TRUSTED_PROXY_HOPS: "1",
}

const stop = (code: number): never => {
  throw new Error(`exit ${code}`)
}

describe("the deployed server's start check (F16, the storefront image)", () => {
  it("lets a complete production env through, read from the runtime env", () => {
    const log = vi.fn()
    const env = checkStorefrontEnvAtStart(PRODUCTION, stop, log)
    expect(env.MEDUSA_BACKEND_URL).toBe("http://qt-s482913-shared:9000")
    expect(env.STOREFRONT_ORIGIN).toBe("https://482913.shop.ornek.com")
    expect(log).not.toHaveBeenCalled()
  })

  it("stops the process with every problem named and no value printed", () => {
    const log = vi.fn()
    const secret = "y".repeat(40)
    expect(() =>
      checkStorefrontEnvAtStart(
        {
          ...PRODUCTION,
          STOREFRONT_PUBLISHABLE_KEY: undefined,
          STOREFRONT_IP_SECRET: secret,
          STOREFRONT_ORIGIN: "not a url",
        },
        stop,
        log
      )
    ).toThrow("exit 1")
    const printed = log.mock.calls.map((call) => String(call[0])).join("\n")
    expect(printed).toContain("STOREFRONT_ORIGIN")
    expect(printed).not.toContain(secret)
    expect(printed).not.toContain("not a url")
  })

  it("names the missing key of a deployed shop (no /dev/storefront-key there)", () => {
    const log = vi.fn()
    expect(() =>
      checkStorefrontEnvAtStart({ ...PRODUCTION, STOREFRONT_PUBLISHABLE_KEY: "" }, stop, log)
    ).toThrow("exit 1")
    expect(String(log.mock.calls[0]?.[0])).toContain("STOREFRONT_PUBLISHABLE_KEY: is missing")
  })
})
