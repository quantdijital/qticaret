import { describe, expect, it } from "vitest"
import {
  badgeOf,
  canSend,
  headlineStatus,
  isRetryable,
  issuesOfTrigger,
  pushSummaryOf,
  syncTone,
  triggersOf,
  waitingIds,
} from "./listing-state"
import type { MarketplaceIssue, ProductListingState, SyncStatus } from "./listings-api"
import { marketplaceSearch } from "./page-search"
import {
  listingSettingsBody,
  listingSettingsSchema,
  listingSettingsValues,
} from "./listing-settings"

const state = (changes: Partial<ProductListingState> = {}): ProductListingState => ({
  product_id: "prod_1",
  statuses: {},
  dirty: false,
  remote_differs: false,
  remote_category_override: null,
  last_issue: null,
  ...changes,
})

const sync = (changes: Partial<SyncStatus> = {}): SyncStatus => ({
  kind: "listings",
  last_started_at: null,
  last_success_at: "2026-12-01T10:00:00Z",
  last_failure_at: null,
  last_error: null,
  age_minutes: 5,
  stalled: false,
  ...changes,
})

const issue = (changes: Partial<MarketplaceIssue> = {}): MarketplaceIssue => ({
  id: "mpiss_1",
  subject_type: "listing",
  subject_id: "mpl_1",
  code: "rejected",
  trigger_type: "listing_rejected",
  remote_code: null,
  text: "Görsel uygun değil",
  field: null,
  transient: false,
  attempts: 1,
  first_seen_at: "2026-12-01T09:00:00Z",
  last_seen_at: "2026-12-01T10:00:00Z",
  resolved_at: null,
  ...changes,
})

describe("the listing badge", () => {
  it("says the worst of the variants' states: a rejected one over the live ones", () => {
    expect(headlineStatus(state({ statuses: { active: 3, rejected: 1 } }))).toBe("rejected")
    expect(headlineStatus(state({ statuses: { active: 2, pending_approval: 1 } }))).toBe(
      "pending_approval"
    )
    expect(headlineStatus(state({ statuses: { active: 2, draft: 0 } }))).toBe("active")
  })

  it("is none for a product never listed or with no counted state", () => {
    expect(badgeOf(null)).toBeNull()
    expect(badgeOf(state())).toBeNull()
  })

  it("carries the changed and differs flags and the last issue", () => {
    expect(
      badgeOf(
        state({
          statuses: { active: 1 },
          dirty: true,
          remote_differs: true,
          last_issue: "rejected",
        })
      )
    ).toEqual({
      status: "active",
      tone: "success",
      dirty: true,
      remoteDiffers: true,
      lastIssue: "rejected",
    })
  })
})

describe("the sync line", () => {
  it("is red once stalled, amber after a failure newer than the success, else plain", () => {
    expect(syncTone(sync({ stalled: true }))).toBe("danger")
    expect(syncTone(sync({ last_failure_at: "2026-12-01T11:00:00Z" }))).toBe("warning")
    expect(syncTone(sync({ last_failure_at: "2026-12-01T09:00:00Z" }))).toBe("neutral")
    expect(syncTone(sync({ last_success_at: null, last_failure_at: "2026-12-01T09:00:00Z" }))).toBe(
      "warning"
    )
  })

  it("lets sending start only on a running channel bound here or not yet", () => {
    expect(canSend(undefined)).toBe(false)
    expect(canSend({ state: "active", bound: "here", syncs: [], open_issues: 0 })).toBe(true)
    expect(canSend({ state: "active", bound: "none", syncs: [], open_issues: 0 })).toBe(true)
    expect(canSend({ state: "active", bound: "elsewhere", syncs: [], open_issues: 0 })).toBe(false)
    expect(canSend({ state: "paused", bound: "here", syncs: [], open_issues: 0 })).toBe(false)
  })
})

describe("the products waiting and a push's summary", () => {
  it("picks the changed and the never-sent drafts of a page", () => {
    const rows = [
      { id: "prod_a", listing: state({ statuses: { active: 1 }, dirty: true }) },
      { id: "prod_b", listing: state({ statuses: { draft: 1 } }) },
      { id: "prod_c", listing: state({ statuses: { active: 1 } }) },
      { id: "prod_d", listing: null },
    ]
    expect(waitingIds(rows)).toEqual(["prod_a", "prod_b"])
  })

  it("reads the job's numbers, anything unread as 0", () => {
    expect(pushSummaryOf({ sent: 4, deferred: 2, invalid: "x" })).toEqual({
      sent: 4,
      matched: 0,
      invalid: 0,
      unchanged: 0,
      deferred: 2,
    })
    expect(pushSummaryOf(null).deferred).toBe(0)
  })
})

describe("the issues' filters", () => {
  it("retries by hand only an open listing issue", () => {
    expect(isRetryable(issue())).toBe(true)
    expect(isRetryable(issue({ subject_type: "order" }))).toBe(false)
    expect(isRetryable(issue({ resolved_at: "2026-12-01T12:00:00Z" }))).toBe(false)
  })

  it("lists the kinds present and filters by one", () => {
    const issues = [
      issue(),
      issue({ id: "mpiss_2", trigger_type: "listing_invalid" }),
      issue({ id: "mpiss_3" }),
    ]
    expect(triggersOf(issues)).toEqual(["listing_rejected", "listing_invalid"])
    expect(issuesOfTrigger(issues, "listing_invalid").map((each) => each.id)).toEqual(["mpiss_2"])
    expect(issuesOfTrigger(issues, null)).toHaveLength(3)
  })

  it("keeps the tab and a word-like kind from the address, nothing else", () => {
    expect(marketplaceSearch({ part: "issues", trigger: "listing_rejected", x: 1 })).toEqual({
      part: "issues",
      trigger: "listing_rejected",
    })
    expect(marketplaceSearch({ trigger: "<script>" })).toEqual({})
  })
})

describe("the listing settings' form", () => {
  it("round-trips the saved settings, an empty carrier as none", () => {
    const values = listingSettingsValues({ vat_rate: 10, cargo_company_id: null })
    expect(values).toEqual({ vat_rate: "10", cargo_company_id: "" })
    expect(listingSettingsBody({ vat_rate: "1", cargo_company_id: " 17 " })).toEqual({
      vat_rate: 1,
      cargo_company_id: "17",
    })
    expect(listingSettingsBody(values)).toEqual({ vat_rate: 10, cargo_company_id: null })
  })

  it("refuses a carrier number that is not digits", () => {
    const parsed = listingSettingsSchema.safeParse({ vat_rate: "20", cargo_company_id: "abc" })
    expect(parsed.success).toBe(false)
  })
})
