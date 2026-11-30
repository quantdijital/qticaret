import { readFileSync } from "node:fs"
import { join } from "node:path"
import { mergePatch } from "../sections/define"
import { PACKING_SLIP_DEFAULTS, isShopPath } from "../sections/packing-slip"
import { parseStored } from "../sections/stored"
import { shippingSection } from "../sections/shipping"

const { full, patch, defaults } = shippingSection

const saved = (slip: Record<string, unknown>) =>
  full.safeParse(mergePatch(defaults, { packing_slip: { ...defaults.packing_slip, ...slip } }))

describe("shipping section: the packing slip's settings", () => {
  it("starts as the slip printed before them: SKU and the shopper's note on, nothing added", () => {
    expect(defaults.packing_slip).toEqual({
      thanks_tr: "",
      thanks_en: "",
      customer_note: true,
      sku: true,
      images: false,
      barcode: false,
      return_info: false,
      return_path: "",
      coupon: "",
    })
    expect(defaults.packing_slip_prices).toBe(false)
    expect(full.safeParse(defaults).success).toBe(true)
  })

  it("reads a row stored before them with the defaults in", () => {
    const values = parseStored("shipping", { packing_slip_prices: true }) as {
      packing_slip: unknown
      packing_slip_prices: boolean
    }

    expect(values.packing_slip).toEqual(PACKING_SLIP_DEFAULTS)
    expect(values.packing_slip_prices).toBe(true)
  })

  it("fills a stored slip missing its newer fields from the defaults, and drops a bad one alone", () => {
    const partial = parseStored("shipping", { packing_slip: { barcode: true } }) as {
      packing_slip: unknown
    }
    const bad = parseStored("shipping", {
      packing_slip_prices: true,
      packing_slip: { ...PACKING_SLIP_DEFAULTS, return_path: "//evil.example/iade" },
    }) as { packing_slip: unknown; packing_slip_prices: boolean }

    expect(partial.packing_slip).toEqual({ ...PACKING_SLIP_DEFAULTS, barcode: true })
    expect(bad.packing_slip).toEqual(PACKING_SLIP_DEFAULTS)
    expect(bad.packing_slip_prices).toBe(true)
  })

  it("takes a part of it alone, the rest kept (a patch merges one level down)", () => {
    expect(patch.safeParse({ packing_slip: { barcode: true } }).success).toBe(true)
    const merged = mergePatch(defaults, { packing_slip: { barcode: true } }) as {
      packing_slip: Record<string, unknown>
    }

    expect(merged.packing_slip).toMatchObject({ barcode: true, sku: true, customer_note: true })
    expect(patch.safeParse({ packing_slip: { banner: "x" } }).success).toBe(false)
  })

  it("keeps short plain texts, trimmed, and refuses long ones or control characters", () => {
    const thanked = saved({ thanks_tr: "  Teşekkürler <b>!  ", coupon: "Sonraki: %10 KOD10" })

    expect(thanked.data?.packing_slip.thanks_tr).toBe("Teşekkürler <b>!")
    expect(thanked.data?.packing_slip.coupon).toBe("Sonraki: %10 KOD10")
    expect(saved({ thanks_en: "a".repeat(281) }).success).toBe(false)
    expect(saved({ coupon: "a".repeat(121) }).success).toBe(false)
    expect(saved({ thanks_tr: "satır\nsatır" }).success).toBe(false)
    expect(saved({ coupon: "kod\u0000" }).success).toBe(false)
  })

  it("asks for the return page's path when the return lines print", () => {
    const missing = saved({ return_info: true, return_path: "" })

    expect(missing.success).toBe(false)
    expect(missing.error?.issues[0]?.message).toBe("shipping.return_path_required")
    expect(saved({ return_info: true, return_path: "/sayfa/iade" }).success).toBe(true)
    expect(saved({ return_info: false, return_path: "" }).success).toBe(true)
  })

  it("takes only a path on the shop's own address for the return page", () => {
    // The panel's copy of the rule runs the same cases (panel packing-slip-rules.spec.ts)
    const cases = JSON.parse(readFileSync(join(__dirname, "shop-path-cases.json"), "utf8")) as {
      inside: string[]
      outside: string[]
    }
    expect(cases.inside.length).toBeGreaterThan(0)
    expect(cases.outside.length).toBeGreaterThan(0)
    for (const inside of cases.inside) {
      expect([inside, isShopPath(inside)]).toEqual([inside, true])
    }
    for (const outside of cases.outside) {
      expect([outside, isShopPath(outside)]).toEqual([outside, false])
    }
    expect(saved({ return_path: "https://evil.example" }).error?.issues[0]?.message).toBe(
      "shipping.return_path_invalid"
    )
  })
})
