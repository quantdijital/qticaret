import { closeLeftStockIssues, closeQuietStockIssues } from "../stock-issues-close"
import { STOCK_ISSUE_CODES } from "../stock-send"

/**
 * PR #690 review O4: the stock sync closes the problems it raised itself
 * once nothing of it stands: a plan with nothing to send and nothing wrong,
 * a listing that left the stock statuses. A content check's own issue on a
 * draft is not the sync's to close.
 */

const service = {
  listMarketplaceIssues: jest.fn(),
  listMarketplaceListings: jest.fn(),
  resolveIssues: jest.fn(),
  updateMarketplaceListings: jest.fn(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

const container = { resolve: jest.fn() }
const at = new Date("2026-12-20T10:00:00Z")

beforeEach(() => {
  jest.clearAllMocks()
})

it("closes every stock code on a quiet listing, and nothing without one", async () => {
  await closeQuietStockIssues(container, "trendyol", ["v1", "v2"], at)
  expect(service.resolveIssues).toHaveBeenCalledWith(
    "trendyol",
    { subject_type: "listing", subject_ids: ["v1", "v2"], codes: [...STOCK_ISSUE_CODES] },
    at
  )
  service.resolveIssues.mockClear()
  await closeQuietStockIssues(container, "trendyol", [], at)
  expect(service.resolveIssues).not.toHaveBeenCalled()
})

it("closes the sync's own issues on listings that left the stock statuses", async () => {
  service.listMarketplaceIssues.mockResolvedValue([
    { subject_id: "v_rejected", code: "no_try_price" },
    { subject_id: "v_active", code: "no_try_price" },
    { subject_id: "v_gone", code: "price_out_of_range" },
    { subject_id: "v_draft", code: "inventory_untracked" },
  ])
  service.listMarketplaceListings.mockResolvedValue([
    { variant_id: "v_rejected", status: "rejected", remote_key: "B1" },
    { variant_id: "v_active", status: "active", remote_key: "B2" },
    { variant_id: "v_draft", status: "draft", remote_key: null },
  ])
  await closeLeftStockIssues(container, "trendyol", at)
  // Only the issues the stock sync raised are read (its own triggers)
  expect(service.listMarketplaceIssues).toHaveBeenCalledWith(
    expect.objectContaining({
      subject_type: "listing",
      trigger_type: ["stock_price_failed", "price_reference_capped"],
      resolved_at: null,
    }),
    expect.anything()
  )
  expect(service.resolveIssues.mock.calls.map((call: unknown[]) => call[1])).toEqual([
    { subject_type: "listing", subject_ids: ["v_rejected"], codes: ["no_try_price"] },
    { subject_type: "listing", subject_ids: ["v_draft"], codes: ["inventory_untracked"] },
    { subject_type: "listing", subject_ids: ["v_gone"], codes: ["price_out_of_range"] },
  ])
})

it("clears a left listing's issue mark, so a return with the cause reopens it (ORTA-1)", async () => {
  service.listMarketplaceIssues.mockResolvedValue([
    { subject_id: "v_rejected", code: "no_try_price" },
    { subject_id: "v_active", code: "no_try_price" },
  ])
  service.listMarketplaceListings.mockResolvedValue([
    {
      id: "l1",
      variant_id: "v_rejected",
      status: "rejected",
      remote_key: "B1",
      stock_price_hash: "issue:no_try_price",
    },
    {
      id: "l2",
      variant_id: "v_active",
      status: "active",
      remote_key: "B2",
      stock_price_hash: "issue:no_try_price",
    },
  ])
  await closeLeftStockIssues(container, "trendyol", at)
  // The still-planned listing keeps its mark (its issue stays open); the left one loses it:
  // the sync compares `stock_price_hash` with `issue:<code>` and opens the issue again
  expect(service.updateMarketplaceListings).toHaveBeenCalledWith([
    { id: "l1", stock_price_hash: null },
  ])
})

it("reads no listing when the sync has nothing open", async () => {
  service.listMarketplaceIssues.mockResolvedValue([])
  await closeLeftStockIssues(container, "trendyol", at)
  expect(service.listMarketplaceListings).not.toHaveBeenCalled()
  expect(service.resolveIssues).not.toHaveBeenCalled()
})
