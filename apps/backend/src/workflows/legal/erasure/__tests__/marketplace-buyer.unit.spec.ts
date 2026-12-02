import {
  eraseMarketplaceBuyer,
  findMarketplaceBuyerOrders,
  foldName,
  nameHint,
  phoneKey,
} from "../marketplace-buyer"

const eraseOrderRecords = jest.fn()
jest.mock("../orders", () => ({
  eraseOrderRecords: (...args: unknown[]) => eraseOrderRecords(...args) as unknown,
}))

interface Shape {
  phoneIds?: string[]
  remote?: Record<string, string>
  stages?: string[]
  orders?: Record<string, unknown>[]
}

/** A container with the marketplace rows and orders of `shape`. */
function containerOf(shape: Shape) {
  const remote = shape.remote ?? { order_1: "TY-1001", order_2: "TY-1002" }
  const raw = jest.fn(() => Promise.resolve({ rows: (shape.phoneIds ?? []).map((id) => ({ id })) }))
  const graph = jest.fn((input: { filters: Record<string, unknown> }) => {
    const filters = input.filters
    if (filters["display_id"] !== undefined) {
      return Promise.resolve({ data: filters["display_id"] === "7" ? [{ id: "order_2" }] : [] })
    }
    const ids = filters["id"] as string[]
    return Promise.resolve({
      data: (shape.orders ?? []).filter((order) => ids.includes(order["id"] as string)),
    })
  })
  const marketplace = {
    listMarketplaceChannels: jest.fn(() => Promise.resolve([{ sales_channel_id: "sc_ty" }])),
    listMarketplaceOrders: jest.fn((filters: Record<string, unknown>) => {
      const rows = Object.entries(remote).map(([order_id, number]) => ({
        id: `mpo_${order_id}`,
        order_id,
        channel: "trendyol",
        remote_order_number: number,
      }))
      if (typeof filters["remote_order_number"] === "string") {
        return Promise.resolve(
          rows.filter((r) => r.remote_order_number === filters["remote_order_number"])
        )
      }
      const ids = filters["order_id"] as string[]
      return Promise.resolve(rows.filter((row) => ids.includes(row.order_id)))
    }),
    listMarketplacePackages: jest.fn(() =>
      Promise.resolve(
        (shape.stages ?? []).map((stage, index) => ({
          id: `mpkg_${String(index)}`,
          stage,
          superseded_by: null,
          invoice_link_revoked_at: null,
        }))
      )
    ),
    updateMarketplacePackages: jest.fn(() => Promise.resolve()),
    listMarketplaceClaims: jest.fn(() => Promise.resolve([])),
    updateMarketplaceClaims: jest.fn(() => Promise.resolve()),
  }
  const container = {
    resolve: (key: string) =>
      key === "query" ? { graph } : key === "__pg_connection__" ? { raw } : marketplace,
  }
  return { container: container as never, raw, graph, marketplace }
}

const order = (id: string, first: string, last: string, phone = "+90 555 123 45 67") => ({
  id,
  display_id: id === "order_2" ? 7 : 6,
  created_at: "2026-11-30T10:00:00.000Z",
  shipping_address: { first_name: first, last_name: last, phone },
  billing_address: { first_name: first, last_name: last },
})

beforeEach(() => {
  eraseOrderRecords.mockReset().mockResolvedValue({ orders: 1 })
})

describe("a marketplace buyer's search (D6)", () => {
  it("keys a phone by its last ten digits, refusing a short one", () => {
    expect(phoneKey("+90 (555) 123-45-67")).toBe("5551234567")
    expect(phoneKey("05551234567")).toBe("5551234567")
    expect(() => phoneKey("12345")).toThrow("legal.marketplace_search_invalid")
  })

  it("folds names the Turkish way and shows only their first letters", () => {
    expect(foldName("  AYŞE   Işık ")).toBe("ayşe ışık")
    expect(nameHint("Ayşe Nur", "Yılmaz")).toBe("A*** N*** Y***")
    expect(nameHint(null, undefined)).toBeNull()
  })

  it("finds the marketplace orders by phone, digits only", async () => {
    const { container, raw } = containerOf({
      phoneIds: ["order_1"],
      orders: [order("order_1", "Ayşe", "Yılmaz")],
    })
    const found = await findMarketplaceBuyerOrders(container, { phone: "0555 123 45 67" })
    expect(found).toEqual([
      {
        order_id: "order_1",
        display_id: 6,
        channel: "trendyol",
        remote_order_number: "TY-1001",
        created_at: "2026-11-30T10:00:00.000Z",
        name_hint: "A*** Y***",
        erased: false,
      },
    ])
    expect(raw.mock.calls[0]).toEqual([expect.any(String), ["sc_ty", "5551234567", "5551234567"]])
  })

  it("finds by name and order number, ours or the marketplace's, never a stranger", async () => {
    const { container } = containerOf({
      orders: [order("order_1", "Ayşe", "Yılmaz"), order("order_2", "Ayşe", "Yılmaz")],
    })
    const byRemote = await findMarketplaceBuyerOrders(container, {
      name: "ayşe YILMAZ",
      order_number: "TY-1001",
    })
    expect(byRemote.map((each) => each.order_id)).toEqual(["order_1"])
    const byOurs = await findMarketplaceBuyerOrders(container, {
      name: "Yılmaz",
      order_number: "7",
    })
    expect(byOurs.map((each) => each.order_id)).toEqual(["order_2"])
    const stranger = await findMarketplaceBuyerOrders(container, {
      name: "Mehmet Kaya",
      order_number: "TY-1001",
    })
    expect(stranger).toEqual([])
  })

  it("refuses a name alone, or nothing at all", async () => {
    const { container } = containerOf({})
    await expect(findMarketplaceBuyerOrders(container, { name: "Ayşe" })).rejects.toThrow(
      "legal.marketplace_search_invalid"
    )
    await expect(findMarketplaceBuyerOrders(container, {})).rejects.toThrow(
      "legal.marketplace_search_invalid"
    )
  })

  it("refuses a one-letter word in the name: it would match almost anyone (review D5)", async () => {
    const { container } = containerOf({})
    for (const name of ["A", "a y", "Ayşe Y"]) {
      await expect(
        findMarketplaceBuyerOrders(container, { name, order_number: "TY-1001" })
      ).rejects.toThrow("legal.marketplace_search_invalid")
    }
  })

  it("tells an erased order apart", async () => {
    const { container } = containerOf({
      phoneIds: ["order_1"],
      orders: [{ ...order("order_1", "Anonim", ""), shipping_address: { first_name: "Anonim" } }],
    })
    // An erased order keeps no phone: found again by its number, not its phone
    const [found] = await findMarketplaceBuyerOrders(container, { phone: "5551234567" })
    expect(found?.erased).toBe(true)
  })
})

describe("a marketplace buyer's erasure (D6)", () => {
  const now = new Date("2026-12-02T00:00:00.000Z")

  it("erases each marketplace order as a customer's", async () => {
    const { container, marketplace } = containerOf({ stages: ["shipped", "delivered"] })
    expect(await eraseMarketplaceBuyer(container, ["order_1", "order_2"], now)).toEqual({
      orders: 2,
    })
    // The public invoice link closed with it (review D1)
    expect(marketplace.updateMarketplacePackages).toHaveBeenCalledWith({
      id: "mpkg_0",
      invoice_link_revoked_at: now,
    })
    expect(marketplace.updateMarketplacePackages).toHaveBeenCalledTimes(2)
    expect(eraseOrderRecords).toHaveBeenCalledWith(
      container,
      { id: "order_1" },
      expect.stringContaining("@"),
      now
    )
  })

  it("refuses an order that is not a marketplace's", async () => {
    const { container } = containerOf({})
    await expect(eraseMarketplaceBuyer(container, ["order_1", "order_9"], now)).rejects.toThrow(
      "legal.erasure_not_marketplace"
    )
    expect(eraseOrderRecords).not.toHaveBeenCalled()
  })

  it.each(["awaiting", "created", "picking", "invoiced"])(
    "refuses while a package is %s: its address is still needed",
    async (stage) => {
      const { container } = containerOf({ stages: ["shipped", stage] })
      await expect(eraseMarketplaceBuyer(container, ["order_1"], now)).rejects.toThrow(
        "legal.erasure_marketplace_open"
      )
      expect(eraseOrderRecords).not.toHaveBeenCalled()
    }
  )
})
