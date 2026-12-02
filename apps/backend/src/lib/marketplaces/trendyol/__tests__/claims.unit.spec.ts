/* eslint-disable @typescript-eslint/no-non-null-assertion -- the fake's own rows, known to exist */
import { fakeTrendyolAccount, startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import type { FailureLog } from "../../../clients/failure-log"
import { claimStageOf } from "../../claims"
import { createTrendyolAdapter } from "../adapter"
import { remoteClaimOfTrendyol } from "../claims"
import { createTrendyolApi } from "../client"

const quiet = () => undefined
const http = {
  sleep: () => Promise.resolve(),
  logger: { error: quiet, warn: quiet, info: quiet, debug: quiet },
  failureLog: (): FailureLog => ({
    note: () => Promise.resolve(),
    recent: () => Promise.resolve([]),
  }),
}
const market = { market: "default" }
const account = fakeTrendyolAccount()
let fake: FakeTrendyol

const adapter = () =>
  createTrendyolAdapter(
    {
      channel: "trendyol",
      market: "default",
      settings: { seller_id: account.sellerId, test_mode: false },
      secrets: { api_key: account.apiKey, api_secret: account.apiSecret },
    },
    createTrendyolApi({ baseUrl: fake.url, http })
  )

beforeEach(async () => {
  fake = await startFakeTrendyol(account)
})

afterEach(async () => {
  await fake.close()
})

describe("Trendyol claims (T-P8)", () => {
  it("reads a claim's units in our words, the marketplace's reason kept", async () => {
    const claim = fake.claims.add("ORD-1", [{ lineId: 11, units: 2 }], { reasonId: "501" })
    const { items, truncated } = await adapter().fetchClaims!(market, {
      since: new Date(Date.now() - 60_000),
      until: new Date(Date.now() + 60_000),
    })
    expect(truncated).toBe(false)
    expect(items).toHaveLength(1)
    expect(items[0]?.remoteClaimId).toBe(claim.id)
    expect(items[0]?.items).toHaveLength(2)
    expect(items[0]?.items[0]).toMatchObject({
      remoteLineId: "11",
      stage: "waiting",
      remoteStatus: "WaitingInAction",
      reasonCode: "501",
      reason: "size_issue",
      autoAccepted: false,
    })
  })

  it("maps every status word, an unknown one to unknown", () => {
    const read = (status: string) =>
      remoteClaimOfTrendyol({
        id: "1",
        orderNumber: "O",
        claimDate: 1,
        lastModifiedDate: 2,
        items: [
          {
            orderLine: { id: "5" },
            claimItems: [{ id: "a", claimItemStatus: { name: status }, autoAccepted: true }],
          },
        ],
      }).items[0]
    expect(read("Accepted")?.stage).toBe("accepted")
    expect(read("Rejected")?.stage).toBe("rejected")
    expect(read("InAnalysis")?.stage).toBe("in_analysis")
    expect(read("Cancelled")?.stage).toBe("cancelled")
    expect(read("Created")?.stage).toBe("created")
    expect(read("Mystery")?.stage).toBe("unknown")
    expect(read("Accepted")?.autoAccepted).toBe(true)
    // No reason code: ours is "other"
    expect(read("Accepted")?.reason).toBe("other")
  })

  it("takes the claim's stage from its units: one waiting makes it waiting", () => {
    expect(claimStageOf([{ stage: "accepted" }, { stage: "waiting" }])).toBe("waiting")
    expect(claimStageOf([{ stage: "accepted" }, { stage: "rejected" }])).toBe("accepted")
    expect(claimStageOf([{ stage: "cancelled" }])).toBe("cancelled")
    expect(claimStageOf([])).toBe("unknown")
  })

  it("skips and counts a claim with no date, never dating it now (T-P8 follow-up)", async () => {
    fake.claims.add("ORD-8", [{ lineId: 18 }])
    const undated = fake.claims.add("ORD-9", [{ lineId: 19 }])
    // In the fake's window by its value, sent without a date
    const now = Date.now()
    Object.assign(undated, {
      claimDate: { valueOf: () => now, toJSON: () => null },
      lastModifiedDate: null,
    })
    const page = await adapter().fetchClaims!(market, {
      since: new Date(now - 60_000),
      until: new Date(now + 60_000),
    })
    expect(page.items.map((claim) => claim.remoteOrderNumber)).toEqual(["ORD-8"])
    expect(page.skipped).toBe(1)
    // Read by its id it is an error (read again later), never a closed claim
    await expect(adapter().getClaim!(market, undated.id)).rejects.toThrow()
  })

  it("approves the waiting units and reads the claim again by its id", async () => {
    const claim = fake.claims.add("ORD-2", [{ lineId: 12 }])
    const itemIds = claim.items.map((item) => item.id)
    await adapter().decideClaim!(market, claim.id, { kind: "approve", itemIds })
    expect(fake.claims.writes).toEqual([{ kind: "approve", claimId: claim.id, itemIds }])
    const again = await adapter().getClaim!(market, claim.id)
    expect(again?.items[0]?.stage).toBe("accepted")
  })

  it("rejects with the marketplace's reason and the description in the query", async () => {
    const claim = fake.claims.add("ORD-3", [{ lineId: 13 }])
    const itemIds = claim.items.map((item) => item.id)
    await adapter().decideClaim!(market, claim.id, {
      kind: "reject",
      itemIds,
      reasonId: "1651",
      description: "Ürün kullanılmış geldi",
    })
    expect(fake.claims.writes[0]).toMatchObject({
      kind: "reject",
      reasonId: "1651",
      description: "Ürün kullanılmış geldi",
    })
  })

  it("refuses a decision on units no longer waiting (the marketplace's 400)", async () => {
    const claim = fake.claims.add("ORD-4", [{ lineId: 14 }], { status: "Accepted" })
    await expect(
      adapter().decideClaim!(market, claim.id, { kind: "approve", itemIds: [claim.items[0]!.id] })
    ).rejects.toThrow()
    expect(fake.claims.writes).toEqual([])
  })

  it("lists the marketplace's rejection reasons", async () => {
    const reasons = await adapter().claimRejectReasons!(market)
    expect(reasons.map((reason) => reason.id)).toContain("1651")
  })

  it("cancels lines as unsupplied with the reason's id; every line gone closes the package", async () => {
    const pkg = fake.orders.add([
      { barcode: "B1", amount: 100 },
      { barcode: "B2", amount: 50 },
    ])
    const [first, second] = pkg.lines
    await adapter().cancelLines!(
      market,
      String(pkg.id),
      [{ remoteLineId: String(first!.id), qty: first!.quantity }],
      "out_of_stock"
    )
    expect(fake.claims.writes[0]).toMatchObject({ kind: "unsupplied", reasonId: "500" })
    expect(pkg.shipmentPackageStatus).toBe("Created")
    await adapter().cancelLines!(
      market,
      String(pkg.id),
      [{ remoteLineId: String(second!.id), qty: second!.quantity }],
      "defective"
    )
    expect(pkg.shipmentPackageStatus).toBe("UnSupplied")
    // A package no longer open refuses: never a second cancel
    await expect(
      adapter().cancelLines!(
        market,
        String(pkg.id),
        [{ remoteLineId: String(first!.id), qty: 1 }],
        "out_of_stock"
      )
    ).rejects.toThrow()
  })
})
