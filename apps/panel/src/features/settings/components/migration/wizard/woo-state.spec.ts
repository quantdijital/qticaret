import { describe, expect, it } from "vitest"
import type { MigrationJob } from "@/features/settings/api/migration"
import type { MigrationOverview } from "@/features/settings/api/migration-overview"
import {
  connectionProblems,
  notMovedOf,
  wooReportOf,
  wooRunBody,
  wooTiles,
} from "@/features/settings/api/migration-woocommerce"
import { rowsFor } from "@/features/settings/components/migration/completion-rows"
import { kindsFound } from "@/features/settings/components/migration/wizard/kinds"
import {
  draftProblem,
  emptyDraft,
  sinceProblem,
  sourceSpan,
  startOf,
} from "@/features/settings/components/migration/wizard/state"

const KEY = "ck_0123456789abcdef0123456789abcdef01234567"
const SECRET = "cs_0123456789abcdef0123456789abcdef01234567"

describe("WooCommerce connection form", () => {
  it("takes an https address and WooCommerce's own key forms", () => {
    expect(
      connectionProblems({
        siteUrl: " https://magazaniz.com ",
        consumerKey: KEY,
        consumerSecret: SECRET,
      })
    ).toEqual({})
  })

  it("refuses http, a bare name, credentials in the address and bent keys", () => {
    for (const siteUrl of [
      "http://magazaniz.com",
      "magazaniz.com",
      "https://a:b@magazaniz.com",
      "",
    ]) {
      expect(
        connectionProblems({ siteUrl, consumerKey: KEY, consumerSecret: SECRET }).siteUrl
      ).toBe("settings.migration.woocommerce.errors.siteUrl")
    }
    const bent = connectionProblems({
      siteUrl: "https://magazaniz.com",
      consumerKey: SECRET,
      consumerSecret: "cs_kisa",
    })
    expect(bent.consumerKey).toBe("settings.migration.woocommerce.errors.consumerKey")
    expect(bent.consumerSecret).toBe("settings.migration.woocommerce.errors.consumerSecret")
  })
})

describe("WooCommerce in the wizard's draft", () => {
  const today = new Date("2026-12-04T10:00:00+03:00")

  it("takes an empty or a past start date, never one after today", () => {
    expect(sinceProblem("", today)).toBeNull()
    expect(sinceProblem("2024-01-01", today)).toBeNull()
    expect(sinceProblem("2027-01-01", today)).toBe("settings.migration.woocommerce.errors.since")
    expect(sinceProblem("2024-13-40", today)).toBe("settings.migration.woocommerce.errors.since")
  })

  it("asks no file and checks the date only when orders come", () => {
    const draft = { ...emptyDraft("woocommerce"), since: "2999-01-01" }
    expect(draftProblem(draft)).toBe("settings.migration.woocommerce.errors.since")
    expect(draftProblem({ ...draft, bring: "customer" })).toBeNull()
  })

  it("previews what the owner chose and applies what stayed ticked", () => {
    const draft = { ...emptyDraft("woocommerce"), since: "2024-01-01" }
    expect(startOf(draft, "check")).toEqual({
      kind: "woocommerce",
      mode: "check",
      parcel: null,
      kinds: ["customer", "order"],
      since: "2024-01-01",
    })
    expect(startOf({ ...draft, bring: "customer" }, "check")).toEqual({
      kind: "woocommerce",
      mode: "check",
      parcel: null,
      kinds: ["customer"],
    })
    expect(startOf(draft, "apply", ["customer"]).kinds).toEqual(["customer"])
  })

  it("sends the strict body: no parcel, no 301s", () => {
    expect(wooRunBody("apply", ["customer", "order", "url"], "2024-01-01")).toEqual({
      mode: "apply",
      kinds: ["customer", "order"],
      since: "2024-01-01",
    })
    expect(wooRunBody("check", undefined, undefined)).toEqual({ mode: "check" })
  })

  it("offers customers and orders after a preview, never the 301s", () => {
    const job = {
      status: "succeeded",
      input: { source: "woocommerce" },
      result_summary: {
        mode: "check",
        counts: { customer: { read: 12 }, order: { read: 40 }, consent: { read: 3 } },
      },
    } as unknown as MigrationJob
    expect(kindsFound(job)).toEqual(["customer", "order"])
  })
})

describe("the source cards' widths", () => {
  it("leaves no hole in the last row on a tablet or a desktop", () => {
    // Five cards: a tablet's last one takes the row; a desktop's last two take half each
    expect([0, 1, 2, 3, 4].map((index) => sourceSpan(index, 5))).toEqual([
      "lg:col-span-2",
      "lg:col-span-2",
      "lg:col-span-2",
      "lg:col-span-3",
      "sm:col-span-2 lg:col-span-3",
    ])
    // Six (with the team's file): full rows everywhere
    expect(new Set([0, 1, 2, 3, 4, 5].map((index) => sourceSpan(index, 6)))).toEqual(
      new Set(["lg:col-span-2"])
    )
  })
})

describe("a WooCommerce run's summary", () => {
  const summary = {
    run_id: "mrun_9",
    mode: "apply",
    counts: {
      customer: { read: 20, created: 12, found: 6, skipped: 2, failed: 0 },
      order: { read: 50, created: 41, updated: 5, found: 3, skipped: 1, failed: 0 },
    },
    kinds: ["customer", "order"],
    woocommerce: {
      not_moved: { coupons: 4, staff_accounts: 0, subscription_lines: 2, mystery: 9 },
      guests: 7,
      orders_after: null,
      since: "2024-01-01",
      paused: null,
    },
    problems_omitted: 120,
  }

  it("reads the block, lists only what did not move, and counts the tiles", () => {
    const report = wooReportOf(summary)
    expect(report).not.toBeNull()
    if (!report) {
      return
    }
    expect(report.guests).toBe(7)
    expect(report.problemsOmitted).toBe(120)
    expect(notMovedOf(report)).toEqual([
      ["coupons", 4],
      ["subscription_lines", 2],
    ])
    expect(wooTiles({ ...summary, mode: "apply", kinds: ["customer", "order"] }, report)).toEqual([
      ["customersCreated", 12],
      ["customersFound", 6],
      ["guests", 7],
      ["ordersAdded", 41],
      ["ordersUpdated", 5],
      ["problems", 3],
    ])
  })

  it("reads nothing from another source's summary", () => {
    expect(wooReportOf({ mode: "apply", counts: {} })).toBeNull()
  })
})

describe("Farkı al on the migration home", () => {
  const overview = (sources: string[]) =>
    ({
      last_run: null,
      sources,
      kinds: {},
      missing: {
        images: 0,
        post_images: 0,
        summaries: 0,
        category_covers: 0,
        urls: 0,
        descriptions: 0,
      },
      addresses: { total: 0, undecided: 0 },
    }) satisfies MigrationOverview

  it("shows only once something moved from a WooCommerce site", () => {
    const keys = (sources: string[]) => rowsFor(null, overview(sources)).map((row) => row.key)
    expect(keys(["wordpress:eski-magaza.com"])).not.toContain("woocommerce")
    expect(keys(["woocommerce:eski-magaza.com"])).toContain("woocommerce")
  })
})
