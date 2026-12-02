import type { RemoteClaim } from "../../../lib/marketplaces/claims"
import { CLAIM_AUTO_ACCEPT_MS } from "../../../lib/marketplaces/claims"
import { CLAIM_MOVE_COLUMNS, moveClaim } from "../../../modules/marketplace/sql-claims"
import {
  claimItemsOf,
  claimRemoteFields,
  claimRetryAfter,
  nextClaimStatus,
  returnLinesOf,
  withoutBuyer,
} from "../claims-rows"
import { eraseClaims } from "../../legal/erasure/marketplace-buyer"
import { isCancelRequest, liveCancelLines } from "../seller-cancel-send"
import { cancelRetryAfter } from "../seller-cancel"

const claim = (stages: ("waiting" | "accepted" | "created")[]): RemoteClaim => ({
  remoteClaimId: "C1",
  remoteOrderNumber: "O1",
  claimedAt: new Date("2026-12-01T10:00:00Z"),
  updatedAt: new Date("2026-12-01T12:00:00Z"),
  items: stages.map((stage, index) => ({
    remoteItemId: `i${String(index)}`,
    remoteLineId: index === 0 ? "L1" : "L2",
    stage,
    remoteStatus: stage,
    reasonCode: "301",
    reasonName: "Hasarlı",
    reason: "damaged",
    customerNote: null,
    autoAccepted: false,
  })),
})

describe("claim rows (T-P8)", () => {
  it("keeps the shop's decision while the marketplace still waits", () => {
    expect(nextClaimStatus("approving", "waiting")).toBe("approving")
    expect(nextClaimStatus("rejecting", "waiting")).toBe("rejecting")
    expect(nextClaimStatus("waiting", "waiting")).toBe("waiting")
    expect(nextClaimStatus(null, "waiting")).toBe("waiting")
  })

  it("follows the marketplace's word, never ours alone", () => {
    // Accepted by itself after 48 hours, or after our approval
    expect(nextClaimStatus("waiting", "accepted")).toBe("approved")
    expect(nextClaimStatus("approving", "accepted")).toBe("approved")
    // Our approval refused, the marketplace rejected: what it says stands
    expect(nextClaimStatus("approving", "rejected")).toBe("rejected")
    expect(nextClaimStatus("rejected", "in_analysis")).toBe("in_analysis")
    expect(nextClaimStatus("in_analysis", "accepted")).toBe("approved")
    expect(nextClaimStatus("waiting", "cancelled")).toBe("closed")
    // A word we do not know moves nothing
    expect(nextClaimStatus("waiting", "unknown")).toBe("waiting")
    expect(nextClaimStatus(null, "unknown")).toBe("created")
  })

  it("starts the 48 hours when first seen waiting and keeps it", () => {
    const at = new Date("2026-12-01T13:00:00Z")
    const first = claimRemoteFields(claim(["waiting"]), [], null, at)
    expect(first.fields.waiting_since?.toISOString()).toBe("2026-12-01T12:00:00.000Z")
    expect(first.fields.deadline_at?.getTime()).toBe(
      new Date("2026-12-01T12:00:00Z").getTime() + CLAIM_AUTO_ACCEPT_MS
    )
    const kept = claimRemoteFields(
      claim(["waiting"]),
      [],
      { waiting_since: new Date("2026-12-01T11:00:00Z") },
      at
    )
    expect(kept.fields.waiting_since?.toISOString()).toBe("2026-12-01T11:00:00.000Z")
    const created = claimRemoteFields(claim(["created"]), [], null, at)
    expect(created.fields.deadline_at).toBeNull()
  })

  it("records only accepted units bound to a Medusa line, summed per line", () => {
    const items = claimItemsOf(
      claim(["accepted", "accepted", "waiting"]),
      new Map([["L2", "item_2"]])
    )
    expect(items[0]?.line_item_id).toBeNull()
    expect(returnLinesOf(items)).toEqual([{ line_item_id: "item_2", quantity: 1 }])
    const both = claimItemsOf(
      claim(["accepted", "accepted"]),
      new Map([
        ["L1", "item_1"],
        ["L2", "item_1"],
      ])
    )
    expect(returnLinesOf(both)).toEqual([{ line_item_id: "item_1", quantity: 2 }])
  })

  it("backs off doubling, at most an hour", () => {
    const at = new Date(0)
    expect(claimRetryAfter(1, at).getTime()).toBe(2 * 60_000)
    expect(claimRetryAfter(50, at).getTime()).toBe(60 * 60_000)
    expect(cancelRetryAfter(3, at).getTime()).toBe(8 * 60_000)
    expect(cancelRetryAfter(500, at).getTime()).toBe(60 * 60_000)
  })
})

describe("claim moves (checklist #9)", () => {
  it("updates only from the statuses named, with every value bound", async () => {
    const calls: { sql: string; params: unknown[] }[] = []
    const m = {
      execute: (sql: string, params: unknown[]) => {
        calls.push({ sql, params })
        return Promise.resolve([])
      },
    }
    const moved = await moveClaim(m, "mpclm_1", ["waiting"], { status: "approving" })
    expect(moved).toBeNull()
    expect(calls[0]?.sql).toContain("status IN (?)")
    expect(calls[0]?.params).toEqual(["approving", "mpclm_1", "waiting"])
  })

  it("refuses a column outside the list and an empty from", async () => {
    const m = { execute: () => Promise.resolve([]) }
    await expect(moveClaim(m as never, "x", ["waiting"], { "id; drop": 1 })).rejects.toThrow()
    await expect(moveClaim(m as never, "x", [], { status: "waiting" })).rejects.toThrow()
    expect(CLAIM_MOVE_COLUMNS.has("id")).toBe(false)
  })
})

describe("seller cancel's read before the call (checklist #3)", () => {
  const request = {
    lines: [{ remote_line_id: "L1", quantity: 2 }],
    reason: "out_of_stock" as const,
    by: "user_1",
    at: "2026-12-01T00:00:00Z",
  }
  const pkg = (id: string, stage: "created" | "cancelled", cancelled: boolean) => ({
    remoteOrderNumber: "O1",
    remotePackageId: id,
    remoteStatus: stage,
    stage,
    currency: "TRY",
    total: 0,
    createdAt: new Date(0),
    updatedAt: null,
    lines: [
      {
        remoteLineId: "L1",
        barcode: null,
        stockCode: null,
        quantity: 2,
        unitPrice: 100,
        cancelled,
      },
    ],
  })

  it("cancels a live line where it now is (a split moved it)", () => {
    const live = liveCancelLines(
      [pkg("P1", "cancelled", false), pkg("P2", "created", false)],
      request
    )
    expect([...live]).toEqual([["P2", [{ remoteLineId: "L1", qty: 2 }]]])
  })

  it("sends nothing for a line already cancelled: a run that died after its call", () => {
    expect(liveCancelLines([pkg("P1", "created", true)], request).size).toBe(0)
    expect(liveCancelLines([], request).size).toBe(0)
  })
})

describe("security review T-P8 (O1, O3)", () => {
  it("drops the buyer's note from every unit, nothing else", () => {
    const items = claimItemsOf(claim(["waiting"]), new Map())
    const plain = withoutBuyer(items)
    expect(plain.every((item) => item.customer_note === null)).toBe(true)
    expect(plain.map((item) => item.remote_item_id)).toEqual(
      items.map((item) => item.remote_item_id)
    )
  })

  it("erases an order's claims: notes and rejection text gone, a pending rejection kept", async () => {
    const items = claimItemsOf(claim(["waiting"]), new Map())
    const at = new Date("2026-12-06T10:00:00Z")
    const update = jest.fn(() => Promise.resolve([]))
    const container = {
      resolve: () => ({
        listMarketplaceClaims: () =>
          Promise.resolve([
            { id: "c1", status: "rejected", items, erased_at: null },
            { id: "c2", status: "rejecting", items, erased_at: null },
          ]),
        updateMarketplaceClaims: update,
      }),
    }
    expect(await eraseClaims(container as never, ["order_1"], at)).toBe(2)
    expect(update).toHaveBeenCalledWith({
      id: "c1",
      items: withoutBuyer(items),
      reject_text: null,
      erased_at: at,
    })
    expect(update).toHaveBeenCalledWith({ id: "c2", items: withoutBuyer(items), erased_at: at })
  })

  it("sends no cancel request without lines", () => {
    expect(isCancelRequest(null)).toBe(false)
    expect(isCancelRequest({})).toBe(false)
    expect(isCancelRequest({ lines: [] })).toBe(false)
    expect(isCancelRequest({ lines: [{ remote_line_id: "L1", quantity: 1 }] })).toBe(true)
  })
})
