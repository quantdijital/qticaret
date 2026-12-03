import { linkedUnlinkedHere, markLinkUnlinked } from "../link-mark"

function containerWith(metadata: Record<string, unknown> | null) {
  const updateProducts = jest.fn(() => Promise.resolve())
  const listProducts = jest.fn(() => Promise.resolve([{ id: "prod_1", metadata }]))
  const container = { resolve: () => ({ listProducts, updateProducts }) }
  return { container: container as never, updateProducts }
}

describe("the link's keyless mark (PR #690 review O3, linked products)", () => {
  it("is read per channel", () => {
    const metadata = { marketplace_link_unlinked: { trendyol: "G1" } }
    expect(linkedUnlinkedHere(metadata, "trendyol")).toBe(true)
    expect(linkedUnlinkedHere(metadata, "n11")).toBe(false)
    expect(linkedUnlinkedHere(null, "trendyol")).toBe(false)
  })

  it("is written keeping the product's other metadata and other channels' marks", async () => {
    const { container, updateProducts } = containerWith({
      color: "red",
      marketplace_link_unlinked: { n11: "N1" },
    })
    await markLinkUnlinked(container, "prod_1", "trendyol", "G1")
    expect(updateProducts).toHaveBeenCalledWith("prod_1", {
      metadata: { color: "red", marketplace_link_unlinked: { n11: "N1", trendyol: "G1" } },
    })
  })

  it("is not written again when there already", async () => {
    const { container, updateProducts } = containerWith({
      marketplace_link_unlinked: { trendyol: "G1" },
    })
    await markLinkUnlinked(container, "prod_1", "trendyol", "G2")
    expect(updateProducts).not.toHaveBeenCalled()
  })
})
