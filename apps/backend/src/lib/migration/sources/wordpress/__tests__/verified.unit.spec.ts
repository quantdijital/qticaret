import { verifiedOf } from "../reviews"

/** WooCommerce's per-review `verified` comment meta, as an export carries it. */
describe("verifiedOf", () => {
  it("reads 1 as bought and 0 as not", () => {
    expect(verifiedOf("1")).toBe(true)
    expect(verifiedOf(" 1 ")).toBe(true)
    expect(verifiedOf("0")).toBe(false)
  })

  it("says nothing for a review without it or with anything else", () => {
    expect(verifiedOf(undefined)).toBeNull()
    expect(verifiedOf("")).toBeNull()
    expect(verifiedOf("yes")).toBeNull()
    expect(verifiedOf("2")).toBeNull()
  })
})
