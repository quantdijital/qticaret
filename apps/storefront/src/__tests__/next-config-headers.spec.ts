import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { describe, expect, it } from "vitest"
import { ROUTE_LOCALES, routeTo } from "@qticaret/ui/routes"
import type { RouteKey } from "@qticaret/ui/routes"
import nextConfig from "../../next.config"

const headersAt = async (pathname: string) =>
  (
    await unstable_getResponseFromNextConfig({
      url: `http://localhost:8000${pathname}`,
      nextConfig,
    })
  ).headers

const IMAGE_FILE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"

/** adr/0053 Ek 2026-11-15, second review: an SVG opened on its own runs and loads nothing. */
describe("the served image files' own CSP", () => {
  it("is set on the providers' marks and the app's icon", async () => {
    for (const path of ["/marks/visa.png", "/marks/aras.svg", "/icon.svg"]) {
      expect((await headersAt(path)).get("content-security-policy"), path).toBe(IMAGE_FILE_CSP)
    }
  })

  it("is not a page's: the proxy sets those", async () => {
    for (const path of [
      "/",
      "/urun/keten-gomlek",
      "/marks",
      "/fonts/inter-latin.c940764593.woff2",
    ]) {
      expect((await headersAt(path)).get("content-security-policy"), path).toBeNull()
    }
  })
})

/**
 * `next.config.ts` writes its system paths out (Next loads it before the
 * workspace's TypeScript is compiled): its rules must stand on the route
 * map's addresses (docs/24 B-1), in every language the proxy may serve
 * (B-2): a language added to the route map fails here until its row is in
 * the config's `SYSTEM_PATHS`.
 */
describe.each(ROUTE_LOCALES)("the system pages' header rules in %s", (locale) => {
  const at = routeTo as (key: RouteKey, locale: string, params?: Record<string, string>) => string

  it("keep a token link's page from telling the Referer", async () => {
    for (const path of [
      at("previewPage", locale, { token: "x" }),
      at("previewQuickView", locale, { token: "x" }),
      at("subscriptionLeave", locale),
      at("stockAlertConfirm", locale),
      at("maintenanceBypass", locale),
      at("payLink", locale, { token: "x" }),
      at("accountReset", locale),
    ]) {
      expect((await headersAt(path)).get("referrer-policy"), path).toBe("no-referrer")
    }
  })

  it("let a preview be framed and a payment's return be framed by our own pages", async () => {
    const preview = await headersAt(at("previewPage", locale, { token: "x" }))
    expect(preview.get("x-frame-options")).toBeNull()
    for (const path of [at("cart", locale), at("home", locale), at("checkout", locale)]) {
      expect((await headersAt(path)).get("x-frame-options"), path).toBe("DENY")
    }
    for (const path of [at("checkoutReturn", locale), at("checkoutReturnError", locale)]) {
      expect((await headersAt(path)).get("x-frame-options"), path).toBe("SAMEORIGIN")
    }
  })
})

describe("the header rules under a prefix", () => {
  it("frame and hide nothing else: a Turkish name under /en is any page", async () => {
    for (const path of ["/en/onizleme/x", "/en/odeme/sonuc", "/en/abonelik/cik"]) {
      const headers = await headersAt(path)
      expect(headers.get("x-frame-options"), path).toBe("DENY")
      expect(headers.get("referrer-policy"), path).toBe("strict-origin-when-cross-origin")
    }
  })
})
