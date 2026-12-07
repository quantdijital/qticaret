import { orderPageDone, orderRead, orderReadDone, startCursor } from "../cursor"

/** Where a paged source's runs have read to (adr/0042 §9): resume and difference. */

const SOURCE = "woocommerce:bicakatolyesi.com.tr"
const at = (iso: string) => new Date(iso)

describe("paged source cursor", () => {
  it("reads every order on a first run and resumes a stopped one from its page", () => {
    const first = startCursor(null, SOURCE, null)
    const read = orderRead(first, at("2026-12-01T10:00:00Z"))
    expect(read).toMatchObject({ from: 1, after: null })
    // Two pages written, then the site's budget ran out
    let cursor = orderPageDone(first, read.open, 1, "2026-11-30T08:00:00.000Z")
    cursor = orderPageDone(cursor, read.open, 2, "2026-11-29T08:00:00.000Z")
    const resumed = orderRead(startCursor(cursor, SOURCE, null), at("2026-12-02T10:00:00Z"))
    expect(resumed).toMatchObject({ from: 3, after: null })
    // The continued read keeps its first run's start
    expect(resumed.open.started_at).toBe("2026-12-01T10:00:00.000Z")
    expect(cursor.order.high_water).toBe("2026-11-30T08:00:00.000Z")
  })

  it("reads what changed since a finished read, less a day", () => {
    const first = startCursor(null, SOURCE, null)
    const read = orderRead(first, at("2026-12-01T10:00:00Z"))
    const done = orderReadDone(
      orderPageDone(first, read.open, 1, "2026-11-30T08:00:00.000Z"),
      read.open
    )
    // The earlier of its start and the newest change it saw
    expect(done.order).toMatchObject({ done_after: "2026-11-30T08:00:00.000Z", open: null })
    const next = orderRead(startCursor(done, SOURCE, null), at("2026-12-03T10:00:00Z"))
    expect(next.from).toBe(1)
    expect(next.after?.toISOString()).toBe("2026-11-29T08:00:00.000Z")
  })

  it("reads every order again when the start date moves earlier, keeps the mark when later", () => {
    const since = at("2025-01-01T00:00:00Z")
    const base = startCursor(null, SOURCE, since)
    const read = orderRead(base, at("2026-12-01T10:00:00Z"))
    const done = orderReadDone(base, read.open)
    expect(startCursor(done, SOURCE, at("2024-01-01T00:00:00Z")).order.done_after).toBeNull()
    expect(startCursor(done, SOURCE, null).order.done_after).toBeNull()
    expect(startCursor(done, SOURCE, at("2025-06-01T00:00:00Z")).order.done_after).toBe(
      "2026-12-01T10:00:00.000Z"
    )
    // A read in progress is continued only with the start date it counted its pages by
    const open = orderPageDone(base, read.open, 1, null)
    expect(startCursor(open, SOURCE, since).order.open?.page).toBe(2)
    expect(startCursor(open, SOURCE, at("2025-06-01T00:00:00Z")).order.open).toBeNull()
  })
})
