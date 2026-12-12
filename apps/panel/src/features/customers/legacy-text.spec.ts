import { describe, expect, it } from "vitest"
import { plainText } from "./legacy-text"

/** A WooCommerce order's line, its lira sign stored as an entity (the owner's archive, 2026-12-12). */
describe("plainText", () => {
  it("reads entities back as the characters they stand for", () => {
    expect(plainText("İşleme Ücreti (Toplam): &#8378;35")).toBe("İşleme Ücreti (Toplam): ₺35")
    expect(plainText("Kılıf &amp; Bileği &#x20BA;")).toBe("Kılıf & Bileği ₺")
  })

  it("never turns markup into markup: a tag stays text", () => {
    expect(plainText("&lt;b&gt;kalın&lt;/b&gt;")).toBe("<b>kalın</b>")
    expect(plainText("&unknown; &#0; &#99999999;")).toBe("&unknown; &#0; &#99999999;")
  })
})
