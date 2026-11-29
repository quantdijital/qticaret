import { decideSupport } from "../../support-access/permissions"
import { decide } from "../permissions"

/**
 * The `marketing` settings section (its feeds, exclusions and the English
 * Merchant source's `merchant_en_enabled`, docs/24 D1-7): written as the
 * section's other settings are, by the owner and an admin; operations and
 * read-only staff read it, a support session neither writes nor reads it
 * (security review D1-7, unverified point 1).
 */
const PATHS = ["/admin/platform-settings/marketing", "/admin/platform-settings/m%61rketing"]

describe("who saves the marketing settings section", () => {
  it.each(PATHS)("lets the owner and an admin save %s", (path) => {
    expect(decide("owner", "POST", path).allowed).toBe(true)
    expect(decide("admin", "POST", path).allowed).toBe(true)
  })

  it.each(PATHS)("refuses operations and read-only staff on %s", (path) => {
    expect(decide("operations", "POST", path).allowed).toBe(false)
    expect(decide("readonly", "POST", path).allowed).toBe(false)
  })

  it("lets every role read it", () => {
    expect(decide("operations", "GET", PATHS[0] ?? "").allowed).toBe(true)
    expect(decide("readonly", "GET", PATHS[0] ?? "").allowed).toBe(true)
  })

  it.each(PATHS)("refuses a support session saving %s", (path) => {
    expect(decideSupport("POST", path).allowed).toBe(false)
  })

  it("does not list it among a support session's sections", () => {
    expect(decideSupport("GET", PATHS[0] ?? "").allowed).toBe(false)
  })
})
