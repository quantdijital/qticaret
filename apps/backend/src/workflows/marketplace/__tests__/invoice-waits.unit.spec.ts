import { marketplaceInvoiceWaits } from "../orders-channel"

/** A container holding one marketplace order (or none) and its packages. */
function containerOf(marketplace: boolean, packages: Record<string, unknown>[]) {
  const service = {
    listMarketplaceOrders: () => Promise.resolve(marketplace ? [{ id: "mpo_1" }] : []),
    listMarketplacePackages: () => Promise.resolve(packages),
  }
  return { resolve: () => service } as never
}

describe("marketplaceInvoiceWaits (T-P7b, O6)", () => {
  it("never holds another order's invoice", async () => {
    expect(await marketplaceInvoiceWaits(containerOf(false, []), "order_1")).toBe(false)
  })

  it("holds it until a package is picked, a line may still be cancelled", async () => {
    const created = { stage: "created", last_pushed_status: null }
    expect(await marketplaceInvoiceWaits(containerOf(true, [created]), "order_1")).toBe(true)
    expect(await marketplaceInvoiceWaits(containerOf(true, []), "order_1")).toBe(true)
  })

  it("lets it go once picked, or once we told the marketplace a step", async () => {
    const picked = { stage: "picking", last_pushed_status: null }
    const pushed = { stage: "created", last_pushed_status: "picking" }
    expect(await marketplaceInvoiceWaits(containerOf(true, [picked]), "order_1")).toBe(false)
    expect(await marketplaceInvoiceWaits(containerOf(true, [pushed]), "order_1")).toBe(false)
  })
})
