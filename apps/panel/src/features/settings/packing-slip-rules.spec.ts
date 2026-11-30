import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { isShopPath } from "./packing-slip-rules"

// Tests run from the package; the server's copy of the rule runs the same cases
const CASES = join(
  process.cwd(),
  "../backend/src/modules/platform-settings/__tests__/shop-path-cases.json"
)

describe("isShopPath: the panel's copy of the server's rule", () => {
  it("takes and refuses the very paths the server does", () => {
    const cases = JSON.parse(readFileSync(CASES, "utf8")) as {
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
  })
})
