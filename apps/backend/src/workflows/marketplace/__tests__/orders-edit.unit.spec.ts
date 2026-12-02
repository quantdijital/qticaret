import { ValidationError } from "../../../lib/errors"
import { editChanges, editReferenceOf, matchCancelledLines, shippingByItem } from "../orders-edit"
import type { OrderContext } from "../orders-import"
import type { LineRow, OrderRow } from "../orders-rows"

const previewOrderEdit = jest.fn()
const editOrder = jest.fn()
jest.mock("../../orders/edit-order", () => ({
  previewOrderEdit: (...args: unknown[]) => previewOrderEdit(...args) as unknown,
  editOrder: (...args: unknown[]) => editOrder(...args) as unknown,
}))

const line = (over: Partial<LineRow>): LineRow => ({
  id: "mpl_1",
  marketplace_package_id: "mpkg_1",
  remote_line_id: "1",
  line_item_id: "item_a",
  reservation_ids: null,
  quantity: 2,
  cancelled_quantity: 0,
  ...over,
})

const ROW: OrderRow & { order_id: string } = {
  id: "mpo_1",
  remote_order_number: "TY-9",
  order_id: "order_1",
  state: "open",
}

const contextOf = (order: unknown): OrderContext =>
  ({
    container: {
      resolve: () => ({ graph: () => Promise.resolve({ data: order ? [order] : [] }) }),
    },
    channel: "trendyol",
    listingKey: "barcode",
    at: new Date(),
  }) as unknown as OrderContext

const ORDER = {
  id: "order_1",
  status: "pending",
  items: [
    { id: "item_a", quantity: 3 },
    { id: "item_b", quantity: 1 },
  ],
}

beforeEach(() => {
  previewOrderEdit.mockReset().mockResolvedValue({ difference: -100 })
  editOrder.mockReset().mockResolvedValue({ refund_error: null })
})

describe("the part cancel's edit (O6)", () => {
  it("sums what still ships per bound Medusa line", () => {
    const shipping = shippingByItem([
      line({ quantity: 2, cancelled_quantity: 1 }),
      line({ id: "mpl_2", remote_line_id: "2", quantity: 1 }),
      line({ id: "mpl_3", line_item_id: "item_b", quantity: 1, cancelled_quantity: 1 }),
      line({ id: "mpl_4", line_item_id: null }),
    ])
    expect([...shipping]).toEqual([
      ["item_a", 2],
      ["item_b", 0],
    ])
  })

  it("lowers only the lines above what still ships", () => {
    const shipping = new Map([
      ["item_a", 2],
      ["item_b", 1],
    ])
    expect(editChanges(ORDER.items, shipping)).toEqual([{ id: "item_a", quantity: 2 }])
    expect(editChanges([{ id: "item_c", quantity: 5 }], shipping)).toEqual([])
  })

  it("keys the same lowering the same, another one otherwise", () => {
    const a = editReferenceOf("order_1", [{ id: "item_a", quantity: 2 }])
    expect(a).toMatch(/^mp[0-9a-f]{30}$/)
    expect(editReferenceOf("order_1", [{ id: "item_a", quantity: 2 }])).toBe(a)
    expect(editReferenceOf("order_1", [{ id: "item_a", quantity: 1 }])).not.toBe(a)
  })

  it("edits the order to what still ships, by the marketplace, unpaid", async () => {
    const lines = [line({ quantity: 3, cancelled_quantity: 1 })]
    expect(await matchCancelledLines(contextOf(ORDER), ROW, lines)).toBeNull()
    expect(editOrder).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        order_id: "order_1",
        staff_id: "marketplace",
        items: [{ id: "item_a", quantity: 2 }],
        add: [],
        expected: { difference: -100 },
        collected: false,
      })
    )
  })

  it("does nothing without a cancel, on an order already matched or cancelled", async () => {
    expect(await matchCancelledLines(contextOf(ORDER), ROW, [line({})])).toBeNull()
    const matched = [line({ quantity: 4, cancelled_quantity: 1 })]
    expect(await matchCancelledLines(contextOf(ORDER), ROW, matched)).toBeNull()
    const cancelled = { ...ORDER, status: "canceled" }
    expect(
      await matchCancelledLines(contextOf(cancelled), ROW, [line({ cancelled_quantity: 2 })])
    ).toBeNull()
    expect(editOrder).not.toHaveBeenCalled()
  })

  it("tells the shop when the edit is refused, and throws anything else", async () => {
    const lines = [line({ quantity: 3, cancelled_quantity: 1 })]
    editOrder.mockRejectedValueOnce(new ValidationError("orders.edit_after_packing"))
    const issue = await matchCancelledLines(contextOf(ORDER), ROW, lines)
    expect(issue).toMatchObject({
      subject_type: "order",
      subject_id: "TY-9",
      trigger: "order_cancelled_after_pick",
      issue: { code: "state_conflict" },
    })
    expect(issue?.issue.text).toContain("orders.edit_after_packing")
    editOrder.mockRejectedValueOnce(new Error("db down"))
    await expect(matchCancelledLines(contextOf(ORDER), ROW, lines)).rejects.toThrow("db down")
  })

  it("tells the shop when the refund could not be written", async () => {
    editOrder.mockResolvedValueOnce({ refund_error: "payments.refund_failed" })
    const lines = [line({ quantity: 3, cancelled_quantity: 1 })]
    expect(await matchCancelledLines(contextOf(ORDER), ROW, lines)).toMatchObject({
      trigger: "order_import_failed",
    })
  })

  it("leaves an order paid other than by the system provider unedited and unrefunded (M3)", async () => {
    const paid = {
      ...ORDER,
      payment_collections: [{ payments: [{ provider_id: "pp_iyzico_iyzico" }] }],
    }
    const lines = [line({ quantity: 3, cancelled_quantity: 1 })]
    expect(await matchCancelledLines(contextOf(paid), ROW, lines)).toMatchObject({
      subject_id: "TY-9",
      trigger: "order_import_failed",
      issue: { code: "state_conflict" },
    })
    expect(previewOrderEdit).not.toHaveBeenCalled()
    expect(editOrder).not.toHaveBeenCalled()
  })
})
