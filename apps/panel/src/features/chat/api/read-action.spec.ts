import { describe, expect, it } from "vitest"
import { block } from "../actions/action-card.fixtures"
import { messageOf } from "./read"
import { actionOf, rowsPageOf } from "./read-action"

describe("an action block read", () => {
  it("keeps a card of the shape agreed, as sent", () => {
    const card = block()
    expect(actionOf(JSON.parse(JSON.stringify(card)))).toEqual(card)
  })

  it("drops a card it cannot offer buttons on", () => {
    expect(actionOf({ ...block(), kind: "products.delete_all" })).toBeNull()
    expect(actionOf({ ...block(), status: "running" })).toBeNull()
    expect(actionOf({ ...block(), action_id: "../../users" })).toBeNull()
    expect(actionOf({ ...block(), expires_at: "soon" })).toBeNull()
  })

  it("drops parts that are not of the shape, keeps the rest", () => {
    const read = actionOf({
      ...block(),
      warnings: [{ code: "below_cost", text: "" }, { code: "<b>", text: "x" }, "y"],
      fields: [
        { label: "", value: "x" },
        { label: "Kod", value: 5 },
      ],
      screen: { key: "javascript:alert(1)", label: "x" },
      target: { type: "user", id: "u1" },
      counts: { targets: -1, changed: 2.5, unchanged: "3", skipped: 1 },
    })
    expect(read?.warnings).toEqual([])
    expect(read?.fields).toEqual([{ label: "Kod", value: "" }])
    expect(read?.screen).toBeNull()
    expect(read?.target).toBeNull()
    expect(read?.counts).toEqual({ targets: 0, changed: 0, unchanged: 0, skipped: 1 })
  })

  it("keeps who made the run when it is one of the two, else leaves it out", () => {
    expect(actionOf({ ...block(), ran_by: "scheduler" })?.ran_by).toBe("scheduler")
    expect(actionOf({ ...block(), ran_by: "person" })?.ran_by).toBe("person")
    expect(actionOf({ ...block(), ran_by: "admin" })).not.toHaveProperty("ran_by")
  })

  it("is read as a block of a message", () => {
    const card = block()
    const message = messageOf({ id: "m1", role: "assistant", blocks: [card, { type: "x" }] })
    expect(message?.blocks).toEqual([card])
  })
})

describe("a page of a card's rows", () => {
  it("reads the columns, rows, count and currency", () => {
    expect(
      rowsPageOf({
        columns: [{ key: "product", label: "Ürün", format: "text" }],
        rows: [{ product: "Çakı", extra: { a: 1 } }],
        count: 120,
        currency: "try",
      })
    ).toEqual({
      columns: [{ key: "product", label: "Ürün", format: "text" }],
      rows: [{ product: "Çakı", extra: null }],
      count: 120,
      currency: "TRY",
    })
  })

  it("counts at least the rows it holds", () => {
    expect(rowsPageOf({ columns: [], rows: [{ a: 1 }] }).count).toBe(1)
  })
})
