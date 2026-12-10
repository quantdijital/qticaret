import type { MarketplaceIssue } from "./listings-api"

/**
 * The Issues tab's filters and its "Düzelt" link (standard §3): the kinds
 * the server knows (`ISSUE_TRIGGERS`, lib/marketplaces/issues.ts) and, per
 * issue, the screen where it is fixed: the product's page for its content,
 * the Eşleme tab for a category or brand map, the Genel tab for the
 * account. An order's or a job's has none (they are fixed on the
 * marketplace or retry on their own).
 */

export const ISSUE_TRIGGERS = [
  "listing_rejected",
  "listing_needs_document",
  "listing_delisted",
  "listing_invalid",
  "mapping_incomplete",
  "stock_price_failed",
  "price_reference_capped",
  "order_import_failed",
  "oversold",
  "order_cancelled_after_pick",
  "ship_by_approaching",
  "claim_new",
  "claim_deadline",
  "fulfillment_push_failed",
  "credentials_invalid",
  "access_forbidden",
  "webhook_inactive",
  "rate_limited_long",
  "import_gap",
  "sync_stalled",
  "question_new",
  "question_answer_rejected",
  // The product import (adr/0092 Ek 2026-12-03): an item not made or waiting; the run finished
  "import_failed",
  "import_finished",
] as const

export const ISSUE_SUBJECTS = [
  "listing",
  "order",
  "package",
  "account",
  "job",
  "question",
  "import",
] as const

export const ISSUE_STATES = ["open", "resolved", "all"] as const

export type IssueFix =
  | { kind: "product"; productId: string }
  | { kind: "tab"; tab: "mapping" | "general" }
  | { kind: "import" }
  | null

/** Fixed by a map on the Eşleme tab: the category, its attributes, the brand. */
const MAPPING_CODES: ReadonlySet<string> = new Set([
  "mapping_missing",
  "missing_attribute",
  "invalid_value",
  "category_closed",
  "brand_unknown",
])

/** Fixed on the account form (Genel): the keys or their rights. */
const ACCOUNT_CODES: ReadonlySet<string> = new Set(["auth", "forbidden"])

/** Calls that failed: nothing to fix by hand, they are tried again. */
const PASSING_CODES: ReadonlySet<string> = new Set([
  "rate_limited",
  "unavailable",
  "invalid_response",
  "unknown",
])

/** The fields an issue names (`field`, before any `.id`), each with its label key. */
export const ISSUE_FIELDS = [
  "prices",
  "price",
  "price_rule",
  "manage_inventory",
  "barcode",
  "status",
  "title",
  "description",
  "images",
  "attributes",
  "categories",
  "brand",
  "origin_country",
  "cargo_company_id",
] as const

/**
 * The label key of the field an issue names, or null: a code name is never
 * shown as it is (walk defect 4: "TL fiyatı yok · prices").
 */
export function issueFieldKey(field: string | null | undefined): string | null {
  const base = field?.split(".")[0] ?? ""
  const known = ISSUE_FIELDS.find((each) => each === base)
  return known ? `marketplaces.issueFields.${known}` : null
}

export function issueFixOf(issue: MarketplaceIssue): IssueFix {
  if (issue.resolved_at) {
    return null
  }
  // An import's item is decided or tried again on the import screen
  if (issue.subject_type === "import") {
    return { kind: "import" }
  }
  if (issue.subject_type === "account" || ACCOUNT_CODES.has(issue.code)) {
    return { kind: "tab", tab: "general" }
  }
  if (issue.subject_type !== "listing") {
    return null
  }
  if (MAPPING_CODES.has(issue.code) || issue.trigger_type === "mapping_incomplete") {
    return { kind: "tab", tab: "mapping" }
  }
  if (PASSING_CODES.has(issue.code) || !issue.product_id) {
    return null
  }
  return { kind: "product", productId: issue.product_id }
}
