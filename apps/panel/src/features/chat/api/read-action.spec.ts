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
    expect(actionOf({ ...block(), kind: "<script>" })).toBeNull()
    expect(actionOf({ ...block(), kind: 5 })).toBeNull()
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

  it("keeps a card of a kind it does not know yet: the general parts, the server's words", () => {
    const read = actionOf({ ...block(), kind: "products.bulk_archive", title: "Toplu arşiv" })
    expect(read?.kind).toBe("products.bulk_archive")
    expect(read?.title).toBe("Toplu arşiv")
  })

  it("reads the four newer kinds and their new targets", () => {
    for (const kind of [
      "seo.fill_missing",
      "campaigns.create_draft",
      "menus.edit",
      "content.update_draft",
    ]) {
      expect(actionOf({ ...block(), kind })?.kind).toBe(kind)
    }
    expect(actionOf({ ...block(), target: { type: "campaign", id: "bm_1" } })?.target).toEqual({
      type: "campaign",
      id: "bm_1",
    })
    expect(actionOf({ ...block(), target: { type: "menu", id: "smenu_1" } })?.target).toEqual({
      type: "menu",
      id: "smenu_1",
    })
  })

  it("keeps the off-shop host and the written texts, of their shape only", () => {
    const read = actionOf({
      ...block(),
      external_link: { host: "ornek.com" },
      result: {
        text: "2 metin yazıldı.",
        changed: 2,
        failed: 1,
        lines: [
          { record: "Çakı", field: "SEO başlığı", text: "Katlanır çakı" },
          { record: "Bıçak", field: "SEO açıklaması", text: "" },
          "x",
        ],
        lines_total: 12,
      },
    })
    expect(read?.external_link).toEqual({ host: "ornek.com" })
    expect(read?.result?.lines).toEqual([
      { record: "Çakı", field: "SEO başlığı", text: "Katlanır çakı" },
    ])
    expect(read?.result?.lines_total).toBe(12)
    expect(actionOf({ ...block(), external_link: null })?.external_link).toBeNull()
    expect(actionOf({ ...block(), external_link: { host: "" } })?.external_link).toBeNull()
    // A result without lines carries none
    expect(actionOf({ ...block(), result: { text: "x", changed: 1, failed: 0 } })?.result).toEqual({
      text: "x",
      changed: 1,
      failed: 0,
    })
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
