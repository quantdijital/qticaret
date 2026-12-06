import { describe, expect, it } from "vitest"
import { featureLock } from "./features"

const K = "catalog.sample"

/** adr/0085 Ek 2026-12-06: the package grants, the shop switches; the platform's word stays locked. */
describe("featureLock", () => {
  it("leaves a tenant flag and a granted package flag to the shop", () => {
    expect(featureLock({ key: K, owner: "tenant" })).toBeNull()
    expect(featureLock({ key: K, owner: "tenant", granted: true })).toBeNull()
    expect(featureLock({ key: K, owner: "package", granted: true })).toBeNull()
  })

  it("locks a package flag the package does not grant, or an answer that does not say", () => {
    expect(featureLock({ key: K, owner: "package", granted: false })).toBe("not_in_package")
    expect(featureLock({ key: K, owner: "package" })).toBe("not_in_package")
  })

  it("locks a platform flag whatever it says of a grant", () => {
    expect(featureLock({ key: K, owner: "platform", granted: true })).toBe("platform")
    expect(featureLock({ key: K, owner: "platform" })).toBe("platform")
  })

  it("keeps the AI features that spend money or send words out the owner's", () => {
    for (const key of ["ai.platform_credits", "ai.own_keys"]) {
      expect(featureLock({ key, owner: "package", granted: true }, true)).toBeNull()
      expect(featureLock({ key, owner: "package", granted: true }, false)).toBe("owner_only")
      // Not granted says so first, for everyone
      expect(featureLock({ key, owner: "package", granted: false }, false)).toBe("not_in_package")
    }
    expect(featureLock({ key: "ai.reviews", owner: "tenant" }, false)).toBe("owner_only")
    expect(
      featureLock({ key: "catalog.product_videos", owner: "package", granted: true }, false)
    ).toBeNull()
  })
})
