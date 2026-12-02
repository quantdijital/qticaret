import type { MarketplaceAdapter } from "../../../lib/marketplaces/adapter"
import type { RemoteClaim } from "../../../lib/marketplaces/claims"
import { bindUnboundClaims } from "../claims-bind"
import { DECISION_RESEND_AFTER_MS, sendClaimDecisions, sentLately } from "../claims-decide"
import { assertSystemPayments, recordClaimReturn, recordReadiness } from "../claims-return"
import type { ClaimItemRow, ClaimRow } from "../claims-rows"

/**
 * PR #651 follow-ups: a decision sent a short while ago is read again,
 * not sent again; an approved claim whose order is not imported yet waits
 * `unbound` and is bound later, never dropped; a claim is refunded only on
 * the system provider.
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
  line_item_id: "ordli_1",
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
    marketplace_order_id: "mpord_1",
    order_id: "order_1",
    status: "approving",
    remote_status: "WaitingInAction",
    items: [item({ stage: "waiting" })],
    claimed_at: at,
    decision_attempts: 0,
    decision_retry_after: null,
    decision_sent_at: null,
    record_attempts: 0,
    restock: false,
    auto_accepted: false,
    ...over,
  }) as ClaimRow

const context = (extra: Record<string, unknown> = {}) => ({
  container: { resolve: jest.fn(() => extra["query"]) },
  channel: "trendyol" as const,
  at,
})

const waitingClaim: RemoteClaim = {
  remoteClaimId: "C1",
  remoteOrderNumber: "ORD-1",
  claimedAt: at,
  updatedAt: null,
  items: [
    {
      remoteItemId: "u1",
      remoteLineId: "L1",
      stage: "waiting",
      remoteStatus: "WaitingInAction",
      reasonCode: null,
      reasonName: null,
      reason: "other",
      customerNote: null,
      autoAccepted: false,
    },
  ],
}

beforeEach(() => {
  jest.clearAllMocks()
  service.moveClaim.mockResolvedValue({ id: "mpclm_1" })
})

describe("a decision sent lately", () => {
  it("counts as lately within the wait, not after it", () => {
    expect(sentLately({ decision_sent_at: null }, at)).toBe(false)
    const recent = new Date(at.getTime() - DECISION_RESEND_AFTER_MS + 60_000)
    expect(sentLately({ decision_sent_at: recent }, at)).toBe(true)
    const old = new Date(at.getTime() - DECISION_RESEND_AFTER_MS - 1)
    expect(sentLately({ decision_sent_at: old.toISOString() }, at)).toBe(false)
  })

  it("reads the claim again and sends nothing while the decision may still show", async () => {
    const sent = new Date(at.getTime() - 5 * 60_000)
    service.listMarketplaceClaims.mockResolvedValue([claim({ decision_sent_at: sent })])
    const getClaim = jest.fn(() => Promise.resolve(waitingClaim))
    const decideClaim = jest.fn(() => Promise.resolve())
    const adapter = { getClaim, decideClaim } as unknown as MarketplaceAdapter
    await sendClaimDecisions(context(), adapter)
    expect(getClaim).toHaveBeenCalledTimes(1)
    expect(decideClaim).not.toHaveBeenCalled()
    // Counted with its back-off, so it cannot wait for ever
    expect(service.moveClaim).toHaveBeenCalledWith(
      "mpclm_1",
      ["approving"],
      expect.objectContaining({ decision_attempts: 1 })
    )
  })
})

describe("an approved claim not bound yet", () => {
  it("is unbound without its order or a line, skipped with nothing accepted", () => {
    expect(recordReadiness(claim({ items: [item()] }))).toBe("ready")
    expect(recordReadiness(claim({ order_id: null, items: [item()] }))).toBe("unbound")
    expect(recordReadiness(claim({ items: [item(), item({ line_item_id: null })] }))).toBe(
      "unbound"
    )
    expect(recordReadiness(claim({ items: [item({ stage: "rejected" })] }))).toBe("skipped")
  })

  it("records nothing while unbound (no request, no refund)", async () => {
    const container = { resolve: jest.fn() }
    const result = await recordClaimReturn(
      container as never,
      claim({ status: "approved", order_id: null, items: [item()] })
    )
    expect(result).toEqual({ state: "unbound", id: null })
    expect(container.resolve).not.toHaveBeenCalled()
  })

  it("is bound and made pending once its order and lines are imported", async () => {
    service.listMarketplaceClaims.mockResolvedValue([
      claim({
        status: "approved",
        order_id: null,
        marketplace_order_id: null,
        items: [item({ line_item_id: null })],
      }),
    ])
    service.listMarketplaceOrders.mockResolvedValue([{ id: "mpord_9", order_id: "order_9" }])
    service.listMarketplaceOrderLines.mockResolvedValue([
      { remote_line_id: "L1", line_item_id: "ordli_9", marketplace_package_id: "mppkg_9" },
    ])
    service.listMarketplacePackages.mockResolvedValue([
      { id: "mppkg_9", marketplace_order_id: "mpord_9" },
    ])
    expect(await bindUnboundClaims(context())).toBe(1)
    expect(service.updateMarketplaceClaims).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "mpclm_1",
        order_id: "order_9",
        marketplace_order_id: "mpord_9",
        items: [expect.objectContaining({ line_item_id: "ordli_9" })],
      })
    )
    expect(service.moveClaim).toHaveBeenCalledWith(
      "mpclm_1",
      ["approved"],
      expect.objectContaining({ record_state: "pending", record_attempts: 0 })
    )
  })

  it("stays unbound while its order is missing, and is let go after thirty days", async () => {
    service.listMarketplaceOrders.mockResolvedValue([])
    service.listMarketplaceOrderLines.mockResolvedValue([])
    const unbound = { status: "approved" as const, order_id: null, items: [item()] }
    service.listMarketplaceClaims.mockResolvedValue([claim(unbound)])
    expect(await bindUnboundClaims(context())).toBe(0)
    expect(service.moveClaim).toHaveBeenLastCalledWith("mpclm_1", ["approved"], {
      record_state: "unbound",
    })
    const old = new Date(at.getTime() - 31 * 24 * 60 * 60 * 1000)
    service.listMarketplaceClaims.mockResolvedValue([claim({ ...unbound, claimed_at: old })])
    await bindUnboundClaims(context())
    expect(service.moveClaim).toHaveBeenLastCalledWith("mpclm_1", ["approved"], {
      record_state: "skipped",
    })
    expect(service.updateMarketplaceClaims).not.toHaveBeenCalled()
  })
})

describe("the system provider defence", () => {
  const withPayments = (providers: string[]) => ({
    resolve: () => ({
      graph: () =>
        Promise.resolve({
          data: [
            {
              id: "order_1",
              payment_collections: [
                { payments: providers.map((provider_id) => ({ provider_id })) },
              ],
            },
          ],
        }),
    }),
  })

  it("lets an order paid on the system provider through", async () => {
    await expect(
      assertSystemPayments(withPayments(["pp_system_default"]), "order_1")
    ).resolves.toBeUndefined()
  })

  it("refuses an order with any other provider's payment", async () => {
    await expect(
      assertSystemPayments(withPayments(["pp_system_default", "pp_iyzico_iyzico"]), "order_1")
    ).rejects.toThrow("marketplaces.claim_refund_provider")
  })
})
