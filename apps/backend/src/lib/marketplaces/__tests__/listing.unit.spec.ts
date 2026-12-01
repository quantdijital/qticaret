import type { MarketplaceIssue } from "../issues"
import { batches, contentHash, statusAfterOutcome, statusAfterRead, titleDigest } from "../listing"
import type { ListingStatus, RemoteView } from "../listing"

const issue = (code: MarketplaceIssue["code"], transient = false): MarketplaceIssue => ({
  code,
  transient,
  text: "Trendyol'un cümlesi",
  severity: "error",
})

describe("a batch line's outcome", () => {
  it("waits for approval where the channel approves, else is live", () => {
    const ok = { key: "1", ok: true, issues: [] }
    expect(statusAfterOutcome(ok, true)).toEqual({ status: "pending_approval", issues: [] })
    expect(statusAfterOutcome(ok, false)).toEqual({ status: "active", issues: [] })
  })

  it("is rejected, waits for a document, or is an error when only transient", () => {
    const refused = (issues: MarketplaceIssue[]) =>
      statusAfterOutcome({ key: "1", ok: false, issues }, true).status
    expect(refused([issue("rejected")])).toBe("rejected")
    expect(refused([issue("rejected"), issue("needs_document")])).toBe("needs_document")
    expect(refused([issue("unavailable", true)])).toBe("error")
  })
})

describe("reconcile's reading", () => {
  const seen = (status: RemoteView["status"], onSale = false): RemoteView => ({
    status,
    onSale,
    found: true,
  })
  const gone: RemoteView = { status: "unknown", onSale: false, found: false }

  it.each<[ListingStatus, RemoteView, ListingStatus, string | null]>([
    ["pending_approval", seen("approved", true), "active", "approved"],
    ["pending_approval", seen("on_sale", true), "active", "approved"],
    ["active", seen("on_sale", true), "active", null],
    ["pending_approval", seen("rejected"), "rejected", "rejected"],
    ["rejected", seen("rejected"), "rejected", null],
    ["active", seen("needs_document"), "needs_document", "needs_document"],
    ["pending_batch", seen("pending"), "pending_approval", null],
    ["active", gone, "delisted", "delisted"],
    ["pending_approval", gone, "delisted", "delisted"],
    ["pending_batch", gone, "error", null],
    ["paused", seen("rejected"), "paused", null],
    ["draft", seen("on_sale", true), "draft", null],
  ])("%s + %j → %s (%s)", (current, remote, status, event) => {
    expect(statusAfterRead(current, remote)).toEqual({ status, event })
  })
})

describe("batches and hashes", () => {
  it("cuts lines in batches of at most a thousand", () => {
    const lines = Array.from({ length: 2501 }, (_, index) => index)
    expect(batches(lines).map((batch) => batch.length)).toEqual([1000, 1000, 501])
    expect(batches([])).toEqual([])
  })

  const content = {
    key: "1",
    groupId: "prod_1",
    stockCode: "S",
    title: "Bıçak",
    description: "",
    brandId: "1",
    brandName: "Marka",
    categoryId: "100",
    attributes: [
      { id: "2", valueId: "20" },
      { id: "1", text: "x" },
    ],
    vatRate: 20,
    dimensionalWeight: 1,
    originCountry: "TR",
    cargoCompanyId: "10",
    currency: "TRY",
  }

  it("hashes the content by file ids, whatever the attributes' order", () => {
    const hash = contentHash(content, ["file_1"])
    expect(
      contentHash({ ...content, attributes: [...content.attributes].reverse() }, ["file_1"])
    ).toBe(hash)
    expect(contentHash(content, ["file_2"])).not.toBe(hash)
    expect(contentHash({ ...content, title: "Başka" }, ["file_1"])).not.toBe(hash)
  })

  it("digests a title trimmed", () => {
    expect(titleDigest(" Bıçak ")).toBe(titleDigest("Bıçak"))
  })
})
