import { STOCK_DEBOUNCE_MS, STOCK_EVERY_MS, stockRunDue } from "../stock-run"

const at = new Date("2026-12-20T10:00:00Z")
const ago = (ms: number) => new Date(at.getTime() - ms)

describe("stockRunDue", () => {
  it("runs a channel never run, and every five minutes", () => {
    expect(stockRunDue({ stock_synced_at: null, stock_dirty_at: null }, at)).toBe(true)
    expect(stockRunDue({ stock_synced_at: ago(STOCK_EVERY_MS), stock_dirty_at: null }, at)).toBe(
      true
    )
    expect(stockRunDue({ stock_synced_at: ago(60_000), stock_dirty_at: null }, at)).toBe(false)
  })

  it("comes early a minute after a change, not at once (debounced)", () => {
    const synced = ago(90_000)
    expect(stockRunDue({ stock_synced_at: synced, stock_dirty_at: ago(10_000) }, at)).toBe(false)
    expect(
      stockRunDue({ stock_synced_at: synced, stock_dirty_at: ago(STOCK_DEBOUNCE_MS) }, at)
    ).toBe(true)
  })

  it("reads the marks as the database gives them (text too)", () => {
    expect(
      stockRunDue(
        { stock_synced_at: ago(30_000).toISOString(), stock_dirty_at: ago(120_000).toISOString() },
        at
      )
    ).toBe(true)
  })
})
