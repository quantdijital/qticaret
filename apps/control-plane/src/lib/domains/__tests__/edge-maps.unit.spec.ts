import { renderEdgeMaps, twinOf } from "../edge-maps"
import type { EdgeDomainRow } from "../edge-maps"

const PLATFORM = ["qticaret.net", "vitrin.test"]

const row = (changes: Partial<EdgeDomainRow> = {}): EdgeDomainRow => ({
  hostname: "oflazknife.com",
  kind: "custom",
  verification: "verified",
  is_primary: true,
  shop_no: "905389",
  code: "oflazknife",
  status: "active",
  ...changes,
})

const body = (text: string) => text.split("\n").filter((line) => line && !line.startsWith("#"))

describe("the platform nginx's own-domain maps", () => {
  it("pairs an apex with www and a www name with its apex, nothing else", () => {
    expect(twinOf("oflazknife.com")).toBe("www.oflazknife.com")
    expect(twinOf("www.oflazknife.com")).toBe("oflazknife.com")
    expect(twinOf("oflaz.com.tr")).toBe("www.oflaz.com.tr")
    expect(twinOf("shop.oflazknife.com")).toBeNull()
    expect(twinOf("www.shop.oflazknife.com")).toBeNull()
  })

  it("maps a verified apex and sends its www twin to the primary", () => {
    const { maps, skipped } = renderEdgeMaps([row()], PLATFORM)
    expect(body(maps.domains)).toEqual(["oflazknife.com 905389;", "www.oflazknife.com 905389;"])
    expect(body(maps.redirects)).toEqual(["www.oflazknife.com oflazknife.com;"])
    expect(body(maps.primary)).toEqual(["oflazknife oflazknife.com;"])
    expect(skipped).toEqual([])
  })

  it("sends a www primary's apex twin to it", () => {
    const { maps } = renderEdgeMaps([row({ hostname: "www.oflazknife.com" })], PLATFORM)
    expect(body(maps.redirects)).toEqual(["oflazknife.com www.oflazknife.com;"])
  })

  it("sends a twin to the shop's primary own domain, else to the name it pairs with", () => {
    const rows = [
      row({ hostname: "other.com", is_primary: false }),
      row({ hostname: "main.com", is_primary: true }),
    ]
    expect(body(renderEdgeMaps(rows, PLATFORM).maps.redirects)).toEqual([
      "www.main.com main.com;",
      "www.other.com main.com;",
    ])
    const noPrimary = renderEdgeMaps([row({ is_primary: false })], PLATFORM).maps
    expect(body(noPrimary.redirects)).toEqual(["www.oflazknife.com oflazknife.com;"])
    expect(body(noPrimary.primary)).toEqual([])
  })

  it("serves a twin the shop recorded itself instead of redirecting it", () => {
    const rows = [row(), row({ hostname: "www.oflazknife.com", is_primary: false })]
    const { maps } = renderEdgeMaps(rows, PLATFORM)
    expect(body(maps.domains)).toEqual(["oflazknife.com 905389;", "www.oflazknife.com 905389;"])
    expect(body(maps.redirects)).toEqual([])
  })

  it("never takes a twin someone recorded, whatever its state", () => {
    const rows = [
      row(),
      row({
        hostname: "www.oflazknife.com",
        verification: "pending",
        shop_no: "724310",
        code: "other",
      }),
    ]
    const { maps } = renderEdgeMaps(rows, PLATFORM)
    expect(body(maps.domains)).toEqual(["oflazknife.com 905389;"])
    expect(body(maps.redirects)).toEqual([])
  })

  it("leaves out unproved, failed and platform-subdomain rows and closed shops", () => {
    const rows = [
      row({ hostname: "a.com", verification: "pending", is_primary: false }),
      row({ hostname: "b.com", verification: "failed", is_primary: false }),
      row({ hostname: "oflazknife.qticaret.net", kind: "platform_subdomain" }),
      row({ hostname: "c.com", status: "closed", code: "closedshop", shop_no: "111111" }),
      row({ hostname: "d.com", verification: "active", is_primary: false, status: "suspended" }),
    ]
    const { maps } = renderEdgeMaps(rows, PLATFORM)
    expect(body(maps.domains)).toEqual(["d.com 905389;", "www.d.com 905389;"])
    expect(body(maps.primary)).toEqual([])
  })

  it("never writes a value nginx would read as configuration", () => {
    const rows = [
      row({ hostname: "evil.com;}", is_primary: false }),
      row({ hostname: "ok.com", shop_no: "12 ;", code: "okshop" }),
      row({ hostname: "x.com", code: "Bad Code" }),
      row({ hostname: "shop.qticaret.net", is_primary: false }),
      row({ hostname: "qticaret.net", is_primary: false }),
    ]
    const { maps, skipped } = renderEdgeMaps(rows, PLATFORM)
    expect(body(maps.domains)).toEqual([])
    expect(body(maps.redirects)).toEqual([])
    expect(body(maps.primary)).toEqual([])
    expect(skipped.sort()).toEqual(
      ["evil.com;}", "ok.com", "qticaret.net", "shop.qticaret.net", "x.com"].sort()
    )
  })

  it("is the same text for the same records, in any order", () => {
    const rows = [row({ hostname: "b.com", is_primary: false }), row()]
    expect(renderEdgeMaps(rows, PLATFORM)).toEqual(renderEdgeMaps([...rows].reverse(), PLATFORM))
  })
})
