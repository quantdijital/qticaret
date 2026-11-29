import { describe, expect, it } from "vitest"
import { visitorPath } from "@/lib/i18n/visitor-path"

/**
 * The way back to "here" (a sign-in's `?sonra=`) keeps the visitor's
 * language (docs/24 B-3, security review): it is built from the Turkish
 * folder path the proxy hands the page, so it is written again in the
 * visitor's language and never leaves it.
 */
describe("visitorPath", () => {
  it("leaves Turkish as it is", () => {
    expect(visitorPath("/sepet?x=1", "tr")).toBe("/sepet?x=1")
    expect(visitorPath("/urun/bicak", "tr")).toBe("/urun/bicak")
    expect(visitorPath("/", "tr")).toBe("/")
  })

  it("writes a system page in the visitor's language, its query and hash kept", () => {
    expect(visitorPath("/sepet", "en")).toBe("/en/cart")
    expect(visitorPath("/sepet?x=1", "en")).toBe("/en/cart?x=1")
    expect(visitorPath("/odeme#adres", "en")).toBe("/en/checkout#adres")
    expect(visitorPath("/hesap/siparisler", "en")).toBe("/en/account/orders")
  })

  it("fills a page's parameters in", () => {
    expect(visitorPath("/siparis/abc", "en")).toBe("/en/orders/abc")
    expect(visitorPath("/siparis/abc?e=1", "en")).toBe("/en/orders/abc?e=1")
  })

  it("sends a record, which has no address in the language yet, to the language's home page", () => {
    expect(visitorPath("/urun/x", "en")).toBe("/en")
    expect(visitorPath("/urun/x?sonra=1", "en")).toBe("/en")
    expect(visitorPath("/bilinmeyen-sayfa", "en")).toBe("/en")
  })

  it("never writes an address outside the shop", () => {
    for (const path of ["//evil.example/x", "https://evil.example/", "/\\evil.example"]) {
      expect(visitorPath(path, "en").startsWith("/en")).toBe(true)
    }
  })
})
