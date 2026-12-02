import { bindUnboundClaims } from "../claims-bind"
import { decisionStops } from "../claims-decide"
import { assertClaimLines, claimLinesProblem } from "../claims-lines"
import { assertSystemPayments } from "../claims-return"
import { MAX_CLAIM_ATTEMPTS } from "../claims-rows"
import type { ClaimItemRow, ClaimRow } from "../claims-rows"
import { reportIssues } from "../issues"

/**
 * PR #655 low findings: a claim's unit is bound only to a line of its own
 * order; a claim let go after thirty days is raised once as an issue; an
 * order with no payment is not refunded; the decision cap stops at the
 * fifth attempt; a claim's return request is checked like a shopper's.
 */

const service = {
  listMarketplaceClaims: jest.fn(),
  listMarketplaceOrders: jest.fn(),
  listMarketplaceOrderLines: jest.fn(),
  listMarketplacePackages: jest.fn(),
  updateMarketplaceClaims: jest.fn(),
  moveClaim: jest.fn(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))
jest.mock("../issues", () => ({ reportIssues: jest.fn(), alertClaims: jest.fn() }))
jest.mock("../core", () => ({ noteCallFailed: jest.fn(), noteCallWorked: jest.fn() }))
jest.mock("../claims-sync", () => ({ applyClaim: jest.fn() }))

const at = new Date("2026-12-20T10:00:00Z")
const item = (over: Partial<ClaimItemRow> = {}): ClaimItemRow => ({
  remote_item_id: "u1",
  remote_line_id: "L1",
  line_item_id: null,
  stage: "accepted",
  remote_status: "Accepted",
  reason_code: null,
  reason_name: null,
  reason: "other",
  customer_note: null,
  auto_accepted: false,
  ...over,
})
const claim = (over: Partial<ClaimRow> = {}): ClaimRow =>
  ({
    id: "mpclm_1",
    remote_claim_id: "C1",
    remote_order_number: "ORD-1",
    marketplace_order_id: null,
    order_id: null,
    status: "approved",
    remote_status: "Accepted",
    items: [item()],
    claimed_at: at,
    record_attempts: 0,
    ...over,
  }) as ClaimRow
const context = () => ({ container: { resolve: jest.fn() }, channel: "trendyol" as const, at })

beforeEach(() => {
  jest.clearAllMocks()
  service.moveClaim.mockResolvedValue({ id: "mpclm_1" })
})

describe("binding a claim's units", () => {
  it("takes no line of another order's package", async () => {
    service.listMarketplaceClaims.mockResolvedValue([claim()])
    service.listMarketplaceOrders.mockResolvedValue([{ id: "mpord_1", order_id: "order_1" }])
    // Same remote line id on another order's package (a reused id, a bad read)
    service.listMarketplaceOrderLines.mockResolvedValue([
      { remote_line_id: "L1", line_item_id: "ordli_other", marketplace_package_id: "mppkg_2" },
    ])
    service.listMarketplacePackages.mockResolvedValue([
      { id: "mppkg_2", marketplace_order_id: "mpord_2" },
    ])
    expect(await bindUnboundClaims(context())).toBe(0)
    expect(service.updateMarketplaceClaims).not.toHaveBeenCalled()
    expect(service.moveClaim).toHaveBeenLastCalledWith("mpclm_1", ["approved"], {
      record_state: "unbound",
    })
  })

  it("reads no line before its order is there", async () => {
    service.listMarketplaceClaims.mockResolvedValue([claim()])
    service.listMarketplaceOrders.mockResolvedValue([])
    await bindUnboundClaims(context())
    expect(service.listMarketplaceOrderLines).not.toHaveBeenCalled()
  })

  it("raises one issue when a claim is let go after thirty days, none while it waits", async () => {
    service.listMarketplaceOrders.mockResolvedValue([])
    service.listMarketplaceClaims.mockResolvedValue([claim()])
    await bindUnboundClaims(context())
    expect(reportIssues).not.toHaveBeenCalled()
    const old = new Date(at.getTime() - 31 * 24 * 60 * 60 * 1000)
    service.listMarketplaceClaims.mockResolvedValue([claim({ claimed_at: old })])
    await bindUnboundClaims(context())
    expect(reportIssues).toHaveBeenCalledTimes(1)
    expect(jest.mocked(reportIssues).mock.calls[0]?.[2]).toEqual([
      expect.objectContaining({ subject_type: "order", subject_id: "ORD-1" }),
    ])
    // Another run moved it first: not told again
    service.moveClaim.mockResolvedValue(null)
    await bindUnboundClaims(context())
    expect(reportIssues).toHaveBeenCalledTimes(1)
  })
})

describe("the system provider defence", () => {
  const withProviders = (collections: unknown[]) => ({
    resolve: () => ({
      graph: () => Promise.resolve({ data: [{ id: "order_1", payment_collections: collections }] }),
    }),
  })

  it("refuses an order with no payment at all", async () => {
    await expect(assertSystemPayments(withProviders([]), "order_1")).rejects.toThrow(
      "marketplaces.claim_refund_provider"
    )
    await expect(
      assertSystemPayments(withProviders([{ payments: [] }]), "order_1")
    ).rejects.toThrow("marketplaces.claim_refund_provider")
  })
})

describe("the decision's attempt cap", () => {
  const transient = { transient: true, code: "unavailable" as const }

  it("goes on below the cap and stops at it, never past", () => {
    expect(decisionStops(transient, MAX_CLAIM_ATTEMPTS - 1)).toBe(false)
    expect(decisionStops(transient, MAX_CLAIM_ATTEMPTS)).toBe(true)
    expect(decisionStops(transient, MAX_CLAIM_ATTEMPTS + 1)).toBe(true)
  })

  it("stops at once on a refusal; an unknown error is counted", () => {
    expect(decisionStops({ transient: false, code: "state_conflict" }, 1)).toBe(true)
    expect(decisionStops({ transient: false, code: "unknown" }, 1)).toBe(false)
  })
})

describe("a claim's return request lines", () => {
  const items = [
    { id: "ordli_1", quantity: 2 },
    { id: "ordli_2", quantity: 1 },
  ]

  it("takes the order's own lines within what is left", () => {
    expect(claimLinesProblem(items, [], [{ line_item_id: "ordli_1", quantity: 2 }])).toBeNull()
    expect(
      claimLinesProblem(
        items,
        [{ line_item_id: "ordli_1", quantity: 1 }],
        [{ line_item_id: "ordli_1", quantity: 1 }]
      )
    ).toBeNull()
  })

  it("refuses another order's line, more than is left, a repeat or nothing", () => {
    const bad = "marketplaces.claim_lines_invalid"
    expect(claimLinesProblem(items, [], [{ line_item_id: "ordli_9", quantity: 1 }])).toBe(bad)
    expect(
      claimLinesProblem(
        items,
        [{ line_item_id: "ordli_1", quantity: 2 }],
        [{ line_item_id: "ordli_1", quantity: 1 }]
      )
    ).toBe(bad)
    expect(
      claimLinesProblem(
        items,
        [],
        [
          { line_item_id: "ordli_2", quantity: 1 },
          { line_item_id: "ordli_2", quantity: 1 },
        ]
      )
    ).toBe(bad)
    expect(claimLinesProblem(items, [], [])).toBe(bad)
  })

  it("counts the order's earlier requests (409 when the claim asks past them)", async () => {
    const listReturnRequests = jest.fn(() =>
      Promise.resolve([{ items: [{ line_item_id: "ordli_2", quantity: 1 }] }])
    )
    const container = {
      resolve: (key: string) =>
        key === "query"
          ? { graph: () => Promise.resolve({ data: [{ id: "order_1", items }] }) }
          : { listReturnRequests },
    }
    await expect(
      assertClaimLines(container, "order_1", [{ line_item_id: "ordli_2", quantity: 1 }])
    ).rejects.toThrow("marketplaces.claim_lines_invalid")
    await expect(
      assertClaimLines(container, "order_1", [{ line_item_id: "ordli_1", quantity: 1 }])
    ).resolves.toBeUndefined()
  })
})
