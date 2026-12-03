import { describe, expect, it } from "vitest"
import { issueFieldKey, issueFixOf } from "./issue-fix"
import type { MarketplaceIssue } from "./listings-api"

const issue = (changes: Partial<MarketplaceIssue> = {}): MarketplaceIssue => ({
  id: "mpiss_1",
  subject_type: "listing",
  subject_id: "variant_1",
  code: "barcode_missing",
  trigger_type: "listing_invalid",
  remote_code: null,
  text: null,
  field: null,
  transient: false,
  attempts: 1,
  first_seen_at: "2026-12-01T09:00:00Z",
  last_seen_at: "2026-12-01T10:00:00Z",
  resolved_at: null,
  product_id: "prod_1",
  ...changes,
})

describe("issueFixOf (the Issues tab's Düzelt)", () => {
  it("opens the product for its content", () => {
    expect(issueFixOf(issue())).toEqual({ kind: "product", productId: "prod_1" })
    expect(issueFixOf(issue({ code: "no_try_price", trigger_type: "stock_price_failed" }))).toEqual(
      { kind: "product", productId: "prod_1" }
    )
  })

  it("opens the Eşleme tab for a category, attribute or brand map", () => {
    for (const code of ["mapping_missing", "missing_attribute", "brand_unknown"]) {
      expect(issueFixOf(issue({ code }))).toEqual({ kind: "tab", tab: "mapping" })
    }
  })

  it("opens the import screen for a product import's item", () => {
    expect(
      issueFixOf(
        issue({ subject_type: "import", code: "import_conflict", trigger_type: "import_failed" })
      )
    ).toEqual({ kind: "import" })
  })

  it("opens the Genel tab for the account's keys", () => {
    expect(issueFixOf(issue({ subject_type: "account", code: "auth", product_id: null }))).toEqual({
      kind: "tab",
      tab: "general",
    })
  })

  it("offers nothing for an order, a passing failure, a resolved issue or an unknown product", () => {
    expect(issueFixOf(issue({ subject_type: "order", code: "unmatched_sku" }))).toBeNull()
    expect(issueFixOf(issue({ code: "unavailable" }))).toBeNull()
    expect(issueFixOf(issue({ resolved_at: "2026-12-01T11:00:00Z" }))).toBeNull()
    expect(issueFixOf(issue({ product_id: null }))).toBeNull()
  })
})

describe("issueFieldKey (walk defect 4: no code name on the Issues tab)", () => {
  it("names a known field, its id part aside", () => {
    expect(issueFieldKey("prices")).toBe("marketplaces.issueFields.prices")
    expect(issueFieldKey("attributes.47")).toBe("marketplaces.issueFields.attributes")
  })

  it("shows nothing for an unknown or missing field", () => {
    expect(issueFieldKey("ids")).toBeNull()
    expect(issueFieldKey(null)).toBeNull()
  })
})
