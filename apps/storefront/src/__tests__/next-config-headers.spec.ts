import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { describe, expect, it } from "vitest"
import { pathTo } from "@qticaret/ui/routes"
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
 * map's addresses (docs/24 B-1).
 */
describe("the system pages' header rules", () => {
  it("keep a token link's page from telling the Referer", async () => {
    for (const path of [
      pathTo("previewPage", { token: "x" }),
      pathTo("subscriptionLeave"),
      pathTo("stockAlertConfirm"),
      pathTo("maintenanceBypass"),
      pathTo("payLink", { token: "x" }),
    ]) {
      expect((await headersAt(path)).get("referrer-policy"), path).toBe("no-referrer")
    }
  })

  it("let a preview be framed and a payment's return be framed by our own pages", async () => {
    const preview = await headersAt(pathTo("previewPage", { token: "x" }))
    expect(preview.get("x-frame-options")).toBeNull()
    expect((await headersAt(pathTo("cart"))).get("x-frame-options")).toBe("DENY")
    for (const path of [pathTo("checkoutReturn"), pathTo("checkoutReturnError")]) {
      expect((await headersAt(path)).get("x-frame-options"), path).toBe("SAMEORIGIN")
    }
  })
})
