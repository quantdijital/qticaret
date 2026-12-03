import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { linkedUnlinkedHere, markLinkUnlinked } from "../link-mark"

describe("the link's keyless mark (PR #690 review O3, linked products)", () => {
  it("is read per channel", () => {
    const metadata = { marketplace_link_unlinked: { trendyol: "G1" } }
    expect(linkedUnlinkedHere(metadata, "trendyol")).toBe(true)
    expect(linkedUnlinkedHere(metadata, "n11")).toBe(false)
    expect(linkedUnlinkedHere(null, "trendyol")).toBe(false)
  })

  it("is written as its one key in one statement, keeping a mark already there (DÜŞÜK-2)", async () => {
    const raw = jest.fn(() => Promise.resolve({ rows: [] }))
    const container = {
      resolve: (key: string) => {
        if (key !== ContainerRegistrationKeys.PG_CONNECTION) {
          throw new Error(`unexpected ${key}`)
        }
        return { raw }
      },
    }
    await markLinkUnlinked(container as never, "prod_1", "trendyol", "G1")
    expect(raw).toHaveBeenCalledTimes(1)
    const [sql, bindings] = raw.mock.calls[0] as unknown as [string, unknown[]]
    // Only the mark's key is set; the existing channel marks win over the new one (`new || old`)
    expect(sql).toContain("jsonb_set(")
    expect(sql).toContain("jsonb_build_object(?::text, ?::text) || COALESCE(metadata -> ?")
    expect(bindings).toEqual([
      "marketplace_link_unlinked",
      "trendyol",
      "G1",
      "marketplace_link_unlinked",
      "prod_1",
    ])
  })
})
