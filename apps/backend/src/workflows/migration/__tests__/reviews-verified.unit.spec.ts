import type { SourceReview } from "../../../lib/migration/types"
import { MIGRATION_MODULE } from "../../../modules/migration"
import { verifiedPurchase } from "../../../modules/product-reviews/types"
import { migrateReviews } from "../reviews"

/** The old platform's verified-purchase flag through a review migration (F14). */

const review = (key: string, verified: boolean | null): SourceReview => ({
  source_key: key,
  product_source_key: "product:1",
  author: "Ayşe Yılmaz",
  customer_email: null,
  rating: 5,
  title: null,
  body: "İyi.",
  published: true,
  verified_purchase: verified,
  created_at: new Date("2025-06-01T10:00:00Z"),
})

interface Row {
  source_ref: string
  origin: "storefront" | "migration"
  source_verified: boolean
}

function shop(done: string[], rows: Row[]) {
  const added: { source_ref: string; source_verified: boolean }[] = []
  const marks: { verified: readonly string[]; unverified: readonly string[] }[] = []
  const migration = {
    targetsOf: (_source: string, kind: string, keys: string[]) =>
      Promise.resolve(
        new Map(
          kind === "product"
            ? [["product:1", { target_id: "prod_1", status: "done" }]]
            : keys
                .filter((key) => done.includes(key))
                .map((key) => [key, { target_id: `prev_${key}`, status: "done" }])
        )
      ),
    remember: () => Promise.resolve(),
  }
  const reviews = {
    listProductReviews: (filters: { source_ref?: string[]; origin?: string }) =>
      Promise.resolve(
        rows.filter(
          (row) =>
            (filters.source_ref ?? []).includes(row.source_ref) &&
            (filters.origin === undefined || row.origin === filters.origin)
        )
      ),
    addMigratedReviews: (input: { source_ref: string; source_verified: boolean }[]) => {
      added.push(...input)
      return Promise.resolve(input.map((_, index) => `prev_new_${String(index)}`))
    },
    markSourceVerified: (mark: { verified: readonly string[]; unverified: readonly string[] }) => {
      marks.push(mark)
      return Promise.resolve(mark.verified.length + mark.unverified.length)
    },
  }
  const container = {
    resolve: (key: string) => (key === MIGRATION_MODULE ? migration : reviews),
  }
  return { container, added, marks }
}

const progress = () => Promise.resolve()
const audits: [string, Record<string, unknown>][] = []
const audit = (action: string, changes: Record<string, unknown>) => {
  audits.push([action, changes])
  return Promise.resolve()
}
const run = (container: Parameters<typeof migrateReviews>[0], list: SourceReview[], apply = true) =>
  migrateReviews(container, "wp", list, new Set(["product:1"]), new Map(), apply, progress, audit)

beforeEach(() => {
  audits.length = 0
})

describe("migrateReviews: the source's verified-purchase flag", () => {
  it("writes the flag only where the source recorded a purchase", async () => {
    const { container, added } = shop([], [])
    const { counts } = await run(container, [
      review("comment:1", true),
      review("comment:2", false),
      review("comment:3", null),
    ])
    expect(added.map((each) => [each.source_ref, each.source_verified])).toEqual([
      ["wp comment:1", true],
      ["wp comment:2", false],
      ["wp comment:3", false],
    ])
    expect(counts).toMatchObject({ created: 3, verified: 1, marked: 0 })
  })

  it("sets the flag again on reviews moved before, never on one rewritten here", async () => {
    const { container, added, marks } = shop(
      ["comment:1", "comment:2", "comment:3", "comment:4"],
      [
        { source_ref: "wp comment:1", origin: "migration", source_verified: false },
        { source_ref: "wp comment:2", origin: "migration", source_verified: true },
        // Its customer wrote it again here: a purchase here, left alone
        { source_ref: "wp comment:3", origin: "storefront", source_verified: false },
        { source_ref: "wp comment:4", origin: "migration", source_verified: true },
      ]
    )
    const { counts } = await run(container, [
      review("comment:1", true),
      review("comment:2", false),
      review("comment:3", true),
      // The file says nothing: what is there stays
      review("comment:4", null),
    ])
    expect(added).toEqual([])
    expect(marks).toEqual([{ verified: ["wp comment:1"], unverified: ["wp comment:2"] }])
    // Which ones changed, each way, in the audit log
    expect(audits).toEqual([
      ["reviews_verified", { set: ["wp comment:1"], cleared: ["wp comment:2"] }],
    ])
    expect(counts).toMatchObject({ created: 0, found: 4, verified: 0, marked: 2 })
  })

  it("only counts in a dry run", async () => {
    const { container, added, marks } = shop(
      ["comment:1"],
      [{ source_ref: "wp comment:1", origin: "migration", source_verified: false }]
    )
    const { counts } = await run(
      container,
      [review("comment:1", true), review("comment:2", true)],
      false
    )
    expect(added).toEqual([])
    expect(marks).toEqual([])
    expect(audits).toEqual([])
    expect(counts).toMatchObject({ created: 1, verified: 1, marked: 1 })
  })
})

describe("verifiedPurchase", () => {
  it("is a review written here, or one its old platform verified", () => {
    expect(verifiedPurchase({ origin: "storefront", source_verified: false })).toBe(true)
    expect(verifiedPurchase({ origin: "migration", source_verified: true })).toBe(true)
    expect(verifiedPurchase({ origin: "migration", source_verified: false })).toBe(false)
  })
})
