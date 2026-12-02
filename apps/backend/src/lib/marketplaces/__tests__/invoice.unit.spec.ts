import { parseKey } from "@qticaret/server-kit"
import { multipartParts } from "@qticaret/testing"
import { parseEnv } from "../../env"
import { HttpClientMisuse, multipartOf } from "../../clients/request"
import {
  deliveryFor,
  invoiceDocDue,
  invoiceDocsOf,
  invoiceLinkToken,
  invoiceLinkUrl,
  invoiceOfLinkToken,
  isAbroad,
} from "../invoice"
import type { InvoiceDocState } from "../invoice"

const KEY = Buffer.alloc(32, 7)
const OTHER = Buffer.alloc(32, 9)

describe("marketplace invoice documents (T-P7b)", () => {
  it("reads which documents a channel takes", () => {
    expect(invoiceDocsOf({ invoice: "link_file" })).toEqual(["link", "file"])
    expect(invoiceDocsOf({ invoice: "link" })).toEqual(["link"])
    expect(invoiceDocsOf({ invoice: "file" })).toEqual(["file"])
    expect(invoiceDocsOf({ invoice: "none" })).toEqual([])
  })

  it("sends the setting's way, else the other the channel takes, else none", () => {
    expect(deliveryFor("link", ["link", "file"], true)).toBe("link")
    expect(deliveryFor("file", ["link", "file"], true)).toBe("file")
    // No public https address: a link cannot be opened by the marketplace
    expect(deliveryFor("link", ["link", "file"], false)).toBe("file")
    expect(deliveryFor("link", ["link"], false)).toBeNull()
    expect(deliveryFor("file", ["link"], true)).toBe("link")
    expect(deliveryFor("link", [], true)).toBeNull()
  })

  it("takes an order not in lira or shipped abroad as invoiced elsewhere", () => {
    expect(isAbroad({ currency_code: "TRY", shipping_address: { country_code: "TR" } })).toBe(false)
    expect(isAbroad({ currency_code: "try", shipping_address: null })).toBe(false)
    expect(isAbroad({ currency_code: "eur", shipping_address: { country_code: "tr" } })).toBe(true)
    expect(isAbroad({ currency_code: "try", shipping_address: { country_code: "de" } })).toBe(true)
    expect(isAbroad({})).toBe(true)
  })
})

describe("invoiceDocDue", () => {
  const row = (over: Partial<InvoiceDocState> = {}): InvoiceDocState => ({
    stage: "invoiced",
    superseded_by: null,
    last_pushed_status: null,
    invoice_number: "QTA1",
    invoice_doc: "link",
    invoice_link_sent_at: null,
    ...over,
  })

  it("is due once the number is told and the package lives", () => {
    expect(invoiceDocDue(row())).toBe(true)
    expect(invoiceDocDue(row({ stage: "picking", last_pushed_status: "invoiced" }))).toBe(true)
    expect(invoiceDocDue(row({ stage: "shipped" }))).toBe(true)
  })

  it("waits for its number, and never goes twice or for a dead package", () => {
    expect(invoiceDocDue(row({ stage: "picking" }))).toBe(false)
    expect(invoiceDocDue(row({ invoice_number: null }))).toBe(false)
    expect(invoiceDocDue(row({ invoice_doc: null }))).toBe(false)
    expect(invoiceDocDue(row({ invoice_link_sent_at: new Date() }))).toBe(false)
    expect(invoiceDocDue(row({ superseded_by: "mpkg_2" }))).toBe(false)
    expect(invoiceDocDue(row({ stage: "cancelled" }))).toBe(false)
  })
})

describe("the lasting invoice link", () => {
  it("opens only the invoice it was made for, under the key that made it", () => {
    const token = invoiceLinkToken("inv_01ABC", KEY)
    expect(invoiceOfLinkToken(token, KEY)).toBe("inv_01ABC")
    expect(invoiceOfLinkToken(token, OTHER)).toBeNull()
    const [, mac] = token.split(".")
    expect(invoiceOfLinkToken(`inv_01ABD.${mac ?? ""}`, KEY)).toBeNull()
    expect(invoiceOfLinkToken("inv_01ABC", KEY)).toBeNull()
    expect(invoiceOfLinkToken("../etc.passwd", KEY)).toBeNull()
  })

  it("signs under a key of its own, not the hashes' key itself (review D4)", () => {
    const raw = parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY")
    const token = invoiceLinkToken("inv_01ABC")
    expect(invoiceOfLinkToken(token)).toBe("inv_01ABC")
    expect(token).not.toBe(invoiceLinkToken("inv_01ABC", raw))
    expect(invoiceOfLinkToken(invoiceLinkToken("inv_01ABC", raw))).toBeNull()
  })

  it("is made only on a public https address", () => {
    expect(invoiceLinkUrl("inv_1", "http://localhost:9000")).toBeNull()
    expect(invoiceLinkUrl("inv_1", undefined)).toBeNull()
    expect(invoiceLinkUrl("inv_1", "https://api.shop.example/")).toMatch(
      /^https:\/\/api\.shop\.example\/marketplace-invoices\/inv_1\.[\w-]{43}$/
    )
  })
})

describe("multipartOf", () => {
  it("builds fields and one file a server reads back whole", () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x0d, 0x0a])
    const body = multipartOf({
      fields: { invoiceNumber: "EXT-1", shipmentPackageId: "42" },
      file: { field: "file", filename: "EXT-1.pdf", contentType: "application/pdf", bytes },
    })
    expect(body.contentType).toMatch(/^multipart\/form-data; boundary=----qt[0-9a-f]{24}$/)
    const parts = multipartParts(Buffer.from(body.bytes), body.contentType)
    expect(parts.map((part) => [part.name, part.filename])).toEqual([
      ["invoiceNumber", undefined],
      ["shipmentPackageId", undefined],
      ["file", "EXT-1.pdf"],
    ])
    expect(parts[0]?.data.toString()).toBe("EXT-1")
    expect(parts[2]?.contentType).toBe("application/pdf")
    expect(parts[2]?.data.equals(Buffer.from(bytes))).toBe(true)
  })

  it("refuses a name or value that could end its part early", () => {
    const file = { field: "file", filename: "a.pdf", contentType: "application/pdf" }
    const bytes = new Uint8Array([1])
    expect(() => multipartOf({ fields: { a: "x\r\ny" }, file: { ...file, bytes } })).toThrow(
      HttpClientMisuse
    )
    expect(() => multipartOf({ fields: {}, file: { ...file, filename: 'a".pdf', bytes } })).toThrow(
      HttpClientMisuse
    )
    expect(() =>
      multipartOf({ fields: {}, file: { ...file, contentType: "a\nb", bytes } })
    ).toThrow(HttpClientMisuse)
  })
})
