import { fakeTrendyolAccount, startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import type { FailureLog } from "../../../clients/failure-log"
import type { PackageRef } from "../../adapter"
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
  const pkg = fake.orders.add([{ barcode: "8690000000011", quantity: 1, amount: 100 }])
  return {
    id: pkg.id,
    remotePackageId: String(pkg.id),
    lines: pkg.lines.map((line) => ({ remoteLineId: String(line.id), quantity: line.quantity })),
  }
}

const issuedAt = new Date("2026-12-01T09:30:00.000Z")
const PDF = new Uint8Array(Buffer.from("%PDF-1.7\nfake invoice\n%%EOF\n", "latin1"))

beforeAll(async () => {
  fake = await startFakeTrendyol(account)
})

afterAll(async () => {
  await fake.close()
})

describe("Trendyol invoice (T-P7b)", () => {
  it("takes the capability of a link or a file", () => {
    expect(adapter().capabilities(market).invoice).toBe("link_file")
  })

  it("sends a lasting link with the number and the date in epoch ms", async () => {
    const ref = newPackage()
    await adapter().sendInvoice?.(market, ref, {
      number: "QTA2026000000001",
      issuedAt,
      url: "https://shop.example/marketplace-invoices/inv_1.mac",
    })
    expect(fake.invoiceWrites.filter((write) => write.packageId === ref.id)).toEqual([
      {
        packageId: ref.id,
        kind: "link",
        invoiceNumber: "QTA2026000000001",
        invoiceDateTime: issuedAt.getTime(),
        link: "https://shop.example/marketplace-invoices/inv_1.mac",
      },
    ])
  })

  it("sends the PDF as a multipart file, its bytes whole", async () => {
    const ref = newPackage()
    await adapter().sendInvoice?.(market, ref, { number: "EXT-77", issuedAt, pdf: PDF })
    const [write] = fake.invoiceWrites.filter((each) => each.packageId === ref.id)
    expect(write).toMatchObject({
      kind: "file",
      invoiceNumber: "EXT-77",
      invoiceDateTime: issuedAt.getTime(),
      file: { filename: "fatura-EXT-77.pdf", contentType: "application/pdf" },
    })
    expect(write?.file?.bytes.equals(Buffer.from(PDF))).toBe(true)
  })

  it("takes Trendyol's 409 for an invoice it already holds as sent", async () => {
    const ref = newPackage()
    const invoice = { number: "EXT-78", issuedAt, pdf: PDF }
    await adapter().sendInvoice?.(market, ref, invoice)
    await expect(adapter().sendInvoice?.(market, ref, invoice)).resolves.toBeUndefined()
    await expect(
      adapter().sendInvoice?.(market, ref, { ...invoice, url: "https://shop.example/x" })
    ).resolves.toBeUndefined()
    expect(fake.invoiceWrites.filter((write) => write.packageId === ref.id)).toHaveLength(1)
  })

  it("fails on another refusal, and on an invoice with neither link nor PDF", async () => {
    await expect(
      adapter().sendInvoice?.(
        market,
        { remotePackageId: "999999999", lines: [] },
        {
          number: "EXT-79",
          issuedAt,
          pdf: PDF,
        }
      )
    ).rejects.toMatchObject({ providerCode: "http_404" })
    await expect(
      adapter().sendInvoice?.(market, newPackage(), { number: "EXT-80", issuedAt })
    ).rejects.toThrow("link or its PDF")
  })
})
