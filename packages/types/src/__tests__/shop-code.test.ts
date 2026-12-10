import { describe, expect, it } from "vitest"
import {
  RESERVED_SHOP_CODES,
  SHOP_CODE_PATTERN,
  shopCodeFromName,
  shopCodeLookalikeKey,
  shopCodeProblem,
} from "../control-plane/shop-code.js"

describe("a shop code (adr/0091 addendum 2026-12-02 §5)", () => {
  it.each(["mylarte", "bicak-atolyesi", "a1b", "s123456", "vitrinci", "x".repeat(30)])(
    "takes %s",
    (code) => {
      expect(shopCodeProblem(code)).toBeNull()
    }
  )

  it.each([
    "ab",
    "1abc",
    "-abc",
    "abc-",
    "ab--c",
    "ABC",
    "a_b",
    "çatal",
    "xn--bak",
    "x".repeat(31),
  ])("refuses %s by its form", (code) => {
    expect(shopCodeProblem(code)).toBe("cp.slug_invalid")
  })

  it("refuses the platform's own names, the addendum's additions among them", () => {
    for (const code of [
      "www",
      "panel",
      "giris",
      "files",
      "vitrin",
      "dosya",
      "img",
      "git",
      "vpn",
      "sso",
      "oauth",
      "pay",
      "checkout",
      "sepet",
      "guvenlik",
      "security",
      "hesabim",
      "musteri",
      "bayi",
      "partner",
      "kurumsal",
      "kampanya",
      "ticaret",
      "quantdijital",
      "internal",
      "origin",
      "direct",
    ]) {
      expect(shopCodeProblem(code)).toBe("cp.slug_reserved")
    }
    // Too short for the form, reserved all the same should the form ever widen
    for (const code of ["cp", "id", "ws", "m"]) {
      expect(RESERVED_SHOP_CODES.has(code)).toBe(true)
    }
  })

  it("refuses every code ending in -vitrin: it would be another shop's storefront name", () => {
    expect(shopCodeProblem("abc-vitrin")).toBe("cp.slug_reserved")
    expect(shopCodeProblem("my-larte-vitrin")).toBe("cp.slug_reserved")
    expect(shopCodeProblem("abcvitrin")).toBeNull()
    expect(shopCodeProblem("abc-vitrinci")).toBeNull()
  })

  it("lists only names made of a code's characters", () => {
    for (const code of RESERVED_SHOP_CODES) {
      expect(code).toMatch(/^[a-z0-9-]+$/)
    }
    expect(SHOP_CODE_PATTERN.test("mylarte")).toBe(true)
  })

  it("reads look-alikes the same: hyphens dropped, 0 as o, 1 as l", () => {
    expect(shopCodeLookalikeKey("my-larte")).toBe("mylarte")
    expect(shopCodeLookalikeKey("my1arte")).toBe("mylarte")
    expect(shopCodeLookalikeKey("kah-ve-0cak")).toBe("kahveocak")
    expect(shopCodeLookalikeKey("myl4rte")).not.toBe(shopCodeLookalikeKey("mylarte"))
  })

  it("suggests one from a Turkish name", () => {
    expect(shopCodeFromName("Bıçak Atölyesi")).toBe("bicak-atolyesi")
    expect(shopCodeFromName("My L'arte")).toBe("my-larte")
    expect(shopCodeFromName("123 Kahve")).toBe("kahve")
  })
})
