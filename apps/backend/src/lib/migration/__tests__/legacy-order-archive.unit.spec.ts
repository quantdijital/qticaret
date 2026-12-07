import { AdminGetLegacyOrders } from "../../../api/admin/legacy-orders/validators"
import {
  ARCHIVE_STATEMENT_TIMEOUT,
  archivePage,
  archiveWhere,
  likeText,
} from "../../../modules/migration/legacy-search"
import { archiveCustomerOf, legacyArchivePage, legacyOrderById } from "../legacy-order-archive"

/** adr/0042 §4: the panel's read of the whole archive (Siparişler > Önceki platform). */
describe("the archive's search", () => {
  it("is every live row with no search", () => {
    expect(archiveWhere({})).toEqual({ sql: "deleted_at IS NULL", params: [] })
    expect(archiveWhere({ q: "   " })).toEqual({ sql: "deleted_at IS NULL", params: [] })
  })

  it("matches the number on every row, people only on rows not erased, values bound", () => {
    const where = archiveWhere({ q: "Ayşe@Example.com", customer_ids: ["cus_1", "cus_2"] })
    expect(where.sql).toContain("number ILIKE ?")
    expect(where.sql).toContain("erased_at IS NULL AND (LOWER(email) = ?")
    expect(where.sql).toContain("customer_id IN (?, ?)")
    expect(where.sql).not.toContain("Ayşe")
    expect(where.params).toEqual([
      "%Ayşe@Example.com%",
      "ayşe@example.com",
      "%Ayşe@Example.com%",
      "cus_1",
      "cus_2",
    ])
  })

  it("takes the status, and a search's wildcards as themselves", () => {
    const where = archiveWhere({ q: "50%_\\", status_code: "completed" })
    expect(where.sql.startsWith("deleted_at IS NULL AND status_code = ?")).toBe(true)
    expect(where.params[0]).toBe("completed")
    expect(where.params[1]).toBe("%50\\%\\_\\\\%")
    expect(likeText("a%b")).toBe("a\\%b")
    expect(where.sql).not.toContain("customer_id IN")
  })

  it("pages newest first by id and counts the same filter", async () => {
    const execute = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ count: "3" }])
      .mockResolvedValueOnce([{ id: "lord_2", billing_name: "Ayşe Yılmaz" }, { id: "lord_1" }])
    const page = await archivePage({ execute }, { q: "1001" }, { limit: 2, offset: 4 })
    expect(page).toEqual({
      count: 3,
      hits: [
        { id: "lord_2", billing_name: "Ayşe Yılmaz" },
        { id: "lord_1", billing_name: null },
      ],
    })
    // The time limit first, for this transaction only, with no request value in it
    expect(execute.mock.calls[0]).toEqual([
      `SET LOCAL statement_timeout = '${ARCHIVE_STATEMENT_TIMEOUT}'`,
      [],
    ])
    const [listSql, listParams] = execute.mock.calls[2] as [string, unknown[]]
    expect(listSql).toContain("ORDER BY placed_at DESC, id DESC LIMIT ? OFFSET ?")
    expect(listSql).toContain("CASE WHEN erased_at IS NULL THEN")
    expect(listParams.slice(-2)).toEqual([2, 4])
  })
})

describe("who placed an archive row", () => {
  const customer = { id: "cus_1", first_name: "Ayşe", last_name: "Yılmaz", email: "a@x.com" }

  it("names the bound customer, else the guest's billing name", () => {
    expect(archiveCustomerOf({ customer_id: "cus_1", erased_at: null }, customer, "B")).toEqual({
      id: "cus_1",
      name: "Ayşe Yılmaz",
      email: "a@x.com",
    })
    expect(
      archiveCustomerOf({ customer_id: null, erased_at: null }, undefined, "Ali Veli")
    ).toEqual({ id: null, name: "Ali Veli", email: null })
  })

  it("names nobody on an erased row", () => {
    expect(
      archiveCustomerOf({ customer_id: "cus_1", erased_at: new Date() }, customer, "Ayşe")
    ).toEqual({ id: "cus_1", name: null, email: null })
  })
})

describe("the archive's reads", () => {
  const row = {
    id: "lord_1",
    source: "woocommerce",
    number: "1001",
    placed_at: new Date("2025-01-01T09:00:00Z"),
    currency_code: "try",
    total: 10,
    raw_total: { value: "10" },
    status: "completed",
    status_code: "completed",
    source_status: "completed",
    lines: { lines: [] },
    erased_at: null,
    customer_id: "cus_1",
  }

  const containerWith = (service: Record<string, jest.Mock>, graph: jest.Mock) => ({
    resolve: (key: string) => (key === "query" ? { graph } : service),
  })

  it("searches customers by the text and answers each row with its customer", async () => {
    const graph = jest
      .fn()
      .mockResolvedValueOnce({ data: [{ id: "cus_1" }] })
      .mockResolvedValueOnce({ data: [{ id: "cus_1", first_name: "Ayşe", email: "a@x.com" }] })
    const service = {
      legacyArchivePage: jest
        .fn()
        .mockResolvedValue({ hits: [{ id: "lord_1", billing_name: null }], count: 1 }),
      listLegacyOrders: jest.fn().mockResolvedValue([row]),
    }
    const page = await legacyArchivePage(containerWith(service, graph), {
      q: " ayşe ",
      limit: 20,
      offset: 0,
    })
    expect(service.legacyArchivePage).toHaveBeenCalledWith(
      { q: "ayşe", customer_ids: ["cus_1"], status_code: undefined },
      { limit: 20, offset: 0 }
    )
    expect(page.count).toBe(1)
    expect(page.rows[0]).toMatchObject({
      id: "lord_1",
      number: "1001",
      erased: false,
      customer: { id: "cus_1", name: "Ayşe", email: "a@x.com" },
    })
    for (const key of ["customer_id", "email", "source_key", "erased_at"]) {
      expect(page.rows[0]).not.toHaveProperty(key)
    }
  })

  it("asks no customer search without a text", async () => {
    const graph = jest.fn()
    const service = {
      legacyArchivePage: jest.fn().mockResolvedValue({ hits: [], count: 0 }),
      listLegacyOrders: jest.fn(),
    }
    expect(
      await legacyArchivePage(containerWith(service, graph), { limit: 20, offset: 0 })
    ).toEqual({ rows: [], count: 0 })
    expect(graph).not.toHaveBeenCalled()
    expect(service.listLegacyOrders).not.toHaveBeenCalled()
  })

  it("answers the one 404 for an id that is not an order's, before any query", async () => {
    const service = { listLegacyOrders: jest.fn().mockResolvedValue([]) }
    const container = containerWith(service, jest.fn())
    await expect(legacyOrderById(container, "cus_01ABC")).rejects.toThrow("legacy_orders.unknown")
    expect(service.listLegacyOrders).not.toHaveBeenCalled()
    await expect(legacyOrderById(container, "lord_01ABC")).rejects.toThrow("legacy_orders.unknown")
  })
})

describe("the archive's query", () => {
  it("takes paging, a search, a fixed status and the ids-only check, nothing else", () => {
    expect(AdminGetLegacyOrders.parse({})).toEqual({ limit: 20, offset: 0 })
    expect(AdminGetLegacyOrders.parse({ q: " 1001 ", status: "completed" })).toMatchObject({
      q: "1001",
      status: "completed",
    })
    expect(AdminGetLegacyOrders.safeParse({ status: "shipped" }).success).toBe(false)
    expect(AdminGetLegacyOrders.safeParse({ fields: "*email" }).success).toBe(false)
    expect(AdminGetLegacyOrders.safeParse({ customer_id: "cus_1" }).success).toBe(false)
    expect(AdminGetLegacyOrders.safeParse({ q: "x".repeat(101) }).success).toBe(false)
    // Two characters at least (one would match nearly every row); empty is no search
    expect(AdminGetLegacyOrders.safeParse({ q: "a" }).success).toBe(false)
    expect(AdminGetLegacyOrders.safeParse({ q: " a " }).success).toBe(false)
    expect(AdminGetLegacyOrders.safeParse({ q: "ab" }).success).toBe(true)
    expect(AdminGetLegacyOrders.safeParse({ q: "" }).success).toBe(true)
    // The audit-skip contract: ids alone, nothing wider
    expect(AdminGetLegacyOrders.safeParse({ fields: "id,number" }).success).toBe(false)
  })
})
