import { describe, expect, it } from "vitest"
import { featureLock } from "./features"

/** adr/0085 Ek 2026-12-06: the package grants, the shop switches; the platform's word stays locked. */
describe("featureLock", () => {
  it("leaves a tenant flag and a granted package flag to the shop", () => {
    expect(featureLock({ owner: "tenant" })).toBeNull()
    expect(featureLock({ owner: "tenant", granted: true })).toBeNull()
    expect(featureLock({ owner: "package", granted: true })).toBeNull()
  })

  it("locks a package flag the package does not grant, or an answer that does not say", () => {
    expect(featureLock({ owner: "package", granted: false })).toBe("not_in_package")
    expect(featureLock({ owner: "package" })).toBe("not_in_package")
  })

  it("locks a platform flag whatever it says of a grant", () => {
    expect(featureLock({ owner: "platform", granted: true })).toBe("platform")
    expect(featureLock({ owner: "platform" })).toBe("platform")
  })
})
