import { CONTENT_CLOSABLE_CODES } from "../../../lib/marketplaces/issues"
import { assertNotHeld, heldByImport } from "../listings-push-checks"
import { pollBatches } from "../listings-poll"
import { pushListings } from "../listings-push"

/**
 * PR #683 review C2, the verification round: a listing the product import
 * holds for the shop's stock choice (`draft` with its zero guard) gets no
 * content push, so it never reaches `pending_batch` and the poll never
 * makes it `active` with our lower stock before the shop chose.
 */

type Row = Record<string, unknown> & { id: string; status: string }

let rows: Row[] = []
const listListings = jest.fn<Promise<Row[]>, [Record<string, unknown>, unknown?]>()
const updateListings = jest.fn<Promise<unknown>, [unknown]>()
const resolveIssues = jest.fn<Promise<unknown>, unknown[]>()

const matches = (row: Row, filters: Record<string, unknown>) =>
  Object.entries(filters).every(([key, wanted]) => {
    if (key === "channel" || key === "market") return true
    const value = row[key]
    return Array.isArray(wanted) ? wanted.includes(value) : value === wanted
  })

jest.mock("../listings-context", () => ({
  marketplaceOf: () => ({
    listMarketplaceListings: (filters: Record<string, unknown>, config?: unknown) =>
      listListings(filters, config),
    // A copy: the push empties its buffer once written
    updateMarketplaceListings: (updates: unknown[]) => updateListings([...updates]),
    createMarketplaceListings: () => Promise.resolve([]),
    resolveIssues: (...args: unknown[]) => resolveIssues(...args),
  }),
  listingRows: (_c: unknown, _ch: unknown, filters: Record<string, unknown>) =>
    Promise.resolve(rows.filter((row) => matches(row, filters))),
  buildContextOf: () => Promise.resolve({}),
  underListingsLock: (_c: unknown, _ch: unknown, work: () => Promise<unknown>) => work(),
}))
jest.mock("../core", () => ({
  assertRunnable: () => Promise.resolve(),
  noteCallWorked: () => Promise.resolve(),
  noteCallFailed: () => Promise.resolve(),
}))
const push = jest.fn<Promise<{ ref: string }>, [unknown, { key: string }[]]>()
jest.mock("../adapters", () => ({
  openAdapter: () =>
    Promise.resolve({
      pushListings: (market: unknown, items: { key: string }[]) => push(market, items),
      listingRules: {},
    }),
}))
jest.mock("../listings-data", () => ({
  loadSnapshots: () =>
    Promise.resolve([
      {
        id: "prod_1",
        variants: [
          { id: "v1", barcode: "B1" },
          { id: "v2", barcode: "B2" },
        ],
      },
    ]),
}))
jest.mock("../../../lib/marketplaces/listing-build", () => ({
  buildListing: (_p: unknown, variant: { id: string; barcode: string }, opts: { op: string }) => ({
    ok: true,
    payload: { op: opts.op, key: variant.barcode, title: `t-${variant.id}` },
    hash: `h-${variant.id}`,
  }),
}))
jest.mock("../listings-reconcile", () => ({
  remoteViewOf: () => ({}),
  listingCall: (_c: unknown, _ch: unknown, _n: unknown, work: () => Promise<unknown>) => work(),
}))
const reportIssues = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../issues", () => ({ reportIssues: (...args: unknown[]) => reportIssues(...args) }))
jest.mock("../listings-push-checks", () => ({
  ...jest.requireActual<object>("../listings-push-checks"),
  assertStillOpen: () => Promise.resolve(),
  duplicateKeys: () => Promise.resolve(new Set<string>()),
}))

const container = {
  resolve: (key: string) => {
    throw new Error(`unexpected ${key}`)
  },
}

const held: Row = {
  id: "mplst_held",
  product_id: "prod_1",
  variant_id: "v1",
  remote_key: "B1",
  status: "draft",
  zero_guard: true,
  content_hash: null,
  submit_ref: null,
}
const live: Row = {
  id: "mplst_live",
  product_id: "prod_1",
  variant_id: "v2",
  remote_key: "B2",
  status: "active",
  zero_guard: true,
  content_hash: "old",
  submit_ref: null,
}

beforeEach(() => {
  jest.clearAllMocks()
  rows = [held, live]
  listListings.mockImplementation((filters) =>
    Promise.resolve(rows.filter((row) => matches(row, filters)))
  )
  push.mockResolvedValue({ ref: "ref_1" })
})

const touched = () =>
  updateListings.mock.calls.flatMap(([updates]) => (updates as { id: string }[]).map((u) => u.id))

describe("a listing held for the stock choice (review C2)", () => {
  it("is the import's draft with its zero guard, nothing else", () => {
    expect(heldByImport({ status: "draft", zero_guard: true })).toBe(true)
    expect(heldByImport({ status: "draft", zero_guard: false })).toBe(false)
    expect(heldByImport({ status: "draft" })).toBe(false)
    expect(heldByImport({ status: "active", zero_guard: true })).toBe(false)
  })

  it("refuses one product's push at once while a listing of it waits", async () => {
    await expect(assertNotHeld(container, "trendyol", ["prod_1"])).rejects.toThrow(
      "marketplaces.listing_waits_stock_choice"
    )
    await expect(assertNotHeld(container, "trendyol", ["prod_1"], ["v2"])).resolves.toBeUndefined()
    rows = [live]
    await expect(assertNotHeld(container, "trendyol", ["prod_1"])).resolves.toBeUndefined()
  })

  it("lets a push of many products through to the worker, which skips the held lines", async () => {
    await expect(
      assertNotHeld(container, "trendyol", ["prod_1", "prod_2"])
    ).resolves.toBeUndefined()
    expect(listListings).not.toHaveBeenCalled()
  })

  it("is skipped by the content push: counted, nothing sent, written or told", async () => {
    const summary = await pushListings(container, "trendyol", { product_ids: ["prod_1"] })
    expect(summary).toMatchObject({ sent: 1, held: 1, invalid: 0 })
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0]?.[1].map((item) => item.key)).toEqual(["B2"])
    expect(touched()).not.toContain("mplst_held")
    expect(touched()).toContain("mplst_live")
    // The stock sync's own issues stay open: closed only when its line goes (walk defect 4)
    expect(resolveIssues.mock.calls.map((call) => call[1])).toEqual([
      { subject_type: "listing", subject_id: "v2", codes: CONTENT_CLOSABLE_CODES },
    ])
    expect(CONTENT_CLOSABLE_CODES).not.toContain("no_try_price")
    expect(CONTENT_CLOSABLE_CODES).toContain("rejected")
    expect(reportIssues).toHaveBeenCalledWith(container, "trendyol", [], expect.any(Date))
  })

  it("is skipped even when forced (an issue's retry)", async () => {
    const summary = await pushListings(container, "trendyol", {
      product_ids: ["prod_1"],
      variant_ids: ["v1"],
      force: true,
    })
    expect(summary).toMatchObject({ sent: 0, held: 1 })
    expect(push).not.toHaveBeenCalled()
    expect(touched()).toEqual([])
  })

  it("is never made active by the batch poll: it reads only the pending lines", async () => {
    const now = new Date()
    rows = [
      { ...held, remote_key: "B1" },
      { ...live, status: "pending_batch", submit_ref: "ref_1", submitted_at: now },
    ]
    const poll = jest.fn().mockResolvedValue({
      done: true,
      items: [
        { key: "B1", ok: true, issues: [] },
        { key: "B2", ok: true, issues: [] },
      ],
    })
    const adapter = {
      pollListings: poll,
      capabilities: () => ({ listingApproval: false }),
    }
    const summary = await pollBatches(container, "trendyol", adapter as never, now)
    expect(summary).toMatchObject({ batches: 1, done: 1 })
    expect(updateListings).toHaveBeenCalledWith([
      { id: "mplst_live", status: "active", submit_ref: null, issues: null },
    ])
    expect(touched()).not.toContain("mplst_held")
  })
})
