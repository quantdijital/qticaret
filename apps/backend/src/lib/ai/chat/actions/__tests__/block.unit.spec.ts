import { actionBlockOf, secondConfirmOf, statusNow } from "../block"
import type { ActionRow } from "../block"
import { warning } from "../texts"
import { STUCK_MS, UNDO_TTL_MS } from "../types"

/**
 * PR #688 review O1, O4, D7: the card a stuck run, a run failed mid-way
 * and a wide change show, made from the stored row alone.
 */

const MINUTE = 60_000
const now = new Date("2026-12-03T12:00:00Z")

const rowOf = (fields: Partial<ActionRow> = {}): ActionRow => ({
  id: "aiact_1",
  user_id: "user_1",
  conversation_id: "aichat_1",
  message_id: "aimsg_1",
  kind: "products.update_prices",
  locale: "tr",
  payload: {},
  preview: {
    summary: "40 ürünün fiyatı %10 artacak.",
    fields: [],
    table: {
      columns: [{ key: "product", label: "Ürün", format: "text" }],
      rows: [{ product: "Ürün" }],
      total_rows: 300,
    },
    counts: { targets: 40, changed: 40, unchanged: 0, skipped: 0 },
    warnings: [],
    body: null,
    reversible: true,
    screen: "products",
    target: null,
  },
  status: "proposed",
  result: null,
  error_code: null,
  expires_at: new Date(now.getTime() + 10 * MINUTE),
  undo_until: null,
  run_at: null,
  revert_at: null,
  ran_at: null,
  reminded_at: null,
  approved_at: null,
  created_at: now,
  updated_at: now,
  ...fields,
})

const stuckAt = new Date(now.getTime() - STUCK_MS - MINUTE)

describe("a run with no sign of life", () => {
  it("reads as failed past the limit, running before it", () => {
    expect(statusNow(rowOf({ status: "confirmed", updated_at: stuckAt }), now)).toBe("failed")
    expect(statusNow(rowOf({ status: "undoing", updated_at: stuckAt }), now)).toBe("failed")
    expect(
      statusNow(rowOf({ status: "confirmed", updated_at: new Date(now.getTime() - MINUTE) }), now)
    ).toBe("confirmed")
  })

  it("is named interrupted and offers undo for what it kept, from when it became stuck", () => {
    const card = actionBlockOf(
      rowOf({ status: "confirmed", updated_at: stuckAt, result: { undo: { lines: [] } } }),
      [],
      now
    )

    expect(card.status).toBe("failed")
    expect(card.error?.code).toBe("ai.action_interrupted")
    expect(card.undo_until).toBe(new Date(stuckAt.getTime() + STUCK_MS + UNDO_TTL_MS).toISOString())
  })

  it("offers no undo when it kept nothing", () => {
    const card = actionBlockOf(rowOf({ status: "confirmed", updated_at: stuckAt }), [], now)

    expect(card.undo_until).toBeNull()
  })
})

describe("a run failed mid-way", () => {
  it("offers undo while its window is open", () => {
    const card = actionBlockOf(
      rowOf({
        status: "failed",
        error_code: "ai.action_failed",
        result: { undo: { lines: [] } },
        undo_until: new Date(now.getTime() + MINUTE),
      }),
      [],
      now
    )

    expect(card.undo_until).not.toBeNull()
    expect(card.result).toBeNull()
  })
})

describe("the card's table", () => {
  it("takes the stored count when the read trimmed the rows", () => {
    expect(actionBlockOf(rowOf(), [], now).table?.total_rows).toBe(300)
  })
})

describe("the second question", () => {
  it("asks it for a large or every-products change, in the server's words", () => {
    const large = secondConfirmOf(
      { summary: "40 ürünün fiyatı %90 düşecek.", warnings: [warning("large_change", "tr")] },
      "tr"
    )
    const all = actionBlockOf(
      rowOf({
        preview: { ...rowOf().preview, warnings: [warning("all_products", "tr")] },
      }),
      [],
      now
    )

    expect(large?.text).toContain("40 ürünün fiyatı %90 düşecek.")
    expect(large?.text).toContain("Onaylıyor musunuz?")
    expect(all.second_confirm?.text).toContain("40 ürünün fiyatı %10 artacak.")
  })

  it("does not ask it otherwise", () => {
    expect(actionBlockOf(rowOf(), [], now).second_confirm).toBeNull()
    expect(
      secondConfirmOf({ summary: "x", warnings: [warning("below_cost", "tr", 2)] }, "tr")
    ).toBeNull()
  })
})
