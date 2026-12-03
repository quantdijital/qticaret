import { describe, expect, it } from "vitest"
import { crossItem, itemOf, runOf } from "@/features/marketplaces/import/import-fixtures"
import {
  examplePrice,
  formOf,
  importActionOf,
  importIssueReasonKey,
  matchedProducts,
  percentProblem,
  readPercent,
  serverErrorKey,
  startBodyOf,
  stepOf,
} from "@/features/marketplaces/import/import-model"

describe("stepOf", () => {
  it("puts a run on the step its state stands on", () => {
    expect(stepOf(null)).toBe("scan")
    expect(stepOf(runOf("queued"))).toBe("scan")
    expect(stepOf(runOf("scanning"))).toBe("scan")
    expect(stepOf(runOf("ready"))).toBe("review")
    expect(stepOf(runOf("importing"))).toBe("import")
    expect(stepOf(runOf("done"))).toBe("import")
  })

  it("starts a run stopped before its import again at Tara, one stopped during it at Aktar", () => {
    expect(stepOf(runOf("failed"))).toBe("scan")
    expect(stepOf(runOf("cancelled"))).toBe("scan")
    const started = { import_started_at: "2026-12-03T10:00:00Z" }
    expect(stepOf(runOf("failed", started))).toBe("import")
    expect(stepOf(runOf("cancelled", started))).toBe("import")
  })
})

describe("the options", () => {
  it("defaults to drafts, stock, kept marketplace prices and the same price", () => {
    expect(startBodyOf(formOf(null))).toEqual({
      publish: false,
      import_stock: true,
      keep_marketplace_prices: true,
      price_rule: "same",
    })
  })

  it("reads a run's saved options back, an older one without the kept prices as on", () => {
    const form = formOf({
      publish: true,
      import_stock: false,
      price_rule: "percent",
      percent: -12.5,
    })
    expect(form).toMatchObject({
      publish: true,
      importStock: false,
      keepPrices: true,
      percent: "-12,5",
    })
  })

  it("asks for the percent with that rule and keeps it within the server's range", () => {
    const form = { ...formOf(null), priceRule: "percent" as const }
    expect(percentProblem({ ...form, percent: "" })).toBe("required")
    expect(percentProblem({ ...form, percent: "abc" })).toBe("range")
    expect(percentProblem({ ...form, percent: "-91" })).toBe("range")
    expect(percentProblem({ ...form, percent: "201" })).toBe("range")
    expect(percentProblem({ ...form, percent: "-90" })).toBeNull()
    expect(percentProblem({ ...form, percent: "200" })).toBeNull()
    expect(startBodyOf({ ...form, percent: "" })).toBeNull()
    expect(startBodyOf({ ...form, percent: "-10" })).toMatchObject({
      price_rule: "percent",
      percent: -10,
    })
    // The other rules never send it
    expect(startBodyOf({ ...form, priceRule: "none", percent: "999" })).not.toHaveProperty(
      "percent"
    )
  })

  it("reads a percent typed the Turkish way", () => {
    expect(readPercent("12,5")).toBe(12.5)
    expect(readPercent("−10")).toBe(-10)
    expect(readPercent(" +15 ")).toBe(15)
    expect(readPercent("1e3")).toBeNull()
  })

  it("works out the example price for display only", () => {
    const form = formOf(null)
    expect(examplePrice(form)).toBe(50_000)
    expect(examplePrice({ ...form, priceRule: "percent", percent: "-10" })).toBe(45_000)
    expect(examplePrice({ ...form, priceRule: "percent", percent: "" })).toBeNull()
    expect(examplePrice({ ...form, priceRule: "none" })).toBeNull()
  })
})

describe("the items", () => {
  it("links what the scan matched, makes the rest new and leaves a linked or imported one", () => {
    expect(importActionOf(itemOf("a", { decision: "link", reason_code: "all_matched" }))).toBe(
      "link"
    )
    expect(importActionOf(crossItem())).toBe("create")
    expect(
      importActionOf(itemOf("b", { decision: "skip", reason_code: "already_linked" }))
    ).toBeNull()
    expect(importActionOf(itemOf("c", { status: "done" }))).toBeNull()
  })

  it("names our products a conflict's variants matched, once each", () => {
    expect(matchedProducts(crossItem())).toEqual(["prod_1", "prod_2"])
  })

  it("turns the server's keys into the panel's", () => {
    expect(serverErrorKey("marketplaces.import_scan_failed")).toBe(
      "marketplaces.import.serverErrors.import_scan_failed"
    )
    expect(serverErrorKey(null)).toBe("marketplaces.import.serverErrors.unknown")
  })
})

describe("importIssueReasonKey", () => {
  it("says why an import item is on the Sorunlar tab, and nothing for other issues", () => {
    const issue = (code: string, remote_code: string | null, subject_type = "import") => ({
      code,
      remote_code,
      subject_type,
    })
    expect(importIssueReasonKey(issue("import_failed", "variant_unmatched"))).toBe(
      "marketplaces.import.itemErrors.variant_unmatched"
    )
    expect(importIssueReasonKey(issue("import_conflict", "duplicate_barcode"))).toBe(
      "marketplaces.import.reasons.duplicate_barcode"
    )
    expect(importIssueReasonKey(issue("import_failed", "import_stalled"))).toBeNull()
    expect(importIssueReasonKey(issue("import_image_failed", null))).toBeNull()
    expect(importIssueReasonKey(issue("listing_rejected", "x", "listing"))).toBeNull()
  })
})
