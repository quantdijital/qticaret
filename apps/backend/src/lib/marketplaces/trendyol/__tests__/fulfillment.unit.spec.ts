import { fakeTrendyolAccount, startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import type { FailureLog } from "../../../clients/failure-log"
import type { PackageRef } from "../../adapter"
import { issueOf } from "../../issues"
import { createTrendyolAdapter } from "../adapter"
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

const newPackage = (): PackageRef & { id: number } => {
  const pkg = fake.orders.add([{ barcode: "8690000000011", quantity: 2, amount: 100 }])
  return {
    id: pkg.id,
    remotePackageId: String(pkg.id),
    lines: pkg.lines.map((line) => ({ remoteLineId: String(line.id), quantity: line.quantity })),
  }
}

beforeAll(async () => {
  fake = await startFakeTrendyol(account)
})

afterAll(async () => {
  await fake.close()
})

describe("Trendyol package writes (T-P7a)", () => {
  it("sends Picking, then Invoiced with the invoice number, the lines still shipping", async () => {
    const ref = newPackage()
    const trendyol = adapter()
    await trendyol.acknowledge?.(market, ref)
    await trendyol.markInvoiced?.(market, ref, "QTA2026000000123")
    const writes = fake.packageWrites.filter((write) => write.packageId === ref.id)
    expect(writes).toEqual([
      { packageId: ref.id, kind: "status", status: "Picking" },
      {
        packageId: ref.id,
        kind: "status",
        status: "Invoiced",
        invoiceNumber: "QTA2026000000123",
      },
    ])
    expect(fake.orders.packages.find((pkg) => pkg.id === ref.id)?.shipmentPackageStatus).toBe(
      "Invoiced"
    )
  })

  it("is refused out of order: Invoiced before Picking is a refusal, not a success", async () => {
    const ref = newPackage()
    const error: unknown = await adapter()
      .markInvoiced?.(market, ref, "QTA1")
      .then(
        () => null,
        (caught: unknown) => caught
      )
    expect(error).not.toBeNull()
    expect(issueOf(error).transient).toBe(false)
  })

  it("sends the own carrier's tracking number", async () => {
    const ref = newPackage()
    await adapter().setTracking?.(market, ref, "Yurtiçi", "YK123456789")
    expect(fake.orders.packages.find((pkg) => pkg.id === ref.id)?.cargoTrackingNumber).toBe(
      "YK123456789"
    )
  })

  it("makes and reads the agreed carrier's common label as ZPL", async () => {
    const ref = newPackage()
    fake.orders.assignTracking(ref.id, 7_330_000_000_001)
    const label = await adapter().marketplaceLabel?.(market, ref, "7330000000001")
    expect(label).toEqual({ format: "zpl", content: "^XA^FD7330000000001^FS^XZ" })
    expect(fake.packageWrites).toContainEqual({
      packageId: ref.id,
      kind: "label",
      trackingNumber: "7330000000001",
    })
  })

  it("refuses a status call without lines before calling Trendyol", async () => {
    const before = fake.requests.length
    await expect(
      adapter().acknowledge?.(market, { remotePackageId: "1", lines: [] })
    ).rejects.toThrow("shipping lines")
    expect(fake.requests.length).toBe(before)
  })

  it("reads the package's carrier with the order", async () => {
    const ref = newPackage()
    const [read] =
      (await adapter().getOrderPackages?.(
        market,
        String(fake.orders.packages.find((pkg) => pkg.id === ref.id)?.orderNumber)
      )) ?? []
    expect(read?.carrierName).toBe("Trendyol Express Marketplace")
  })
})
