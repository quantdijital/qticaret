import { billingAlertsOf, notifyBillingMoves } from "../billing-alerts"
import { notifyStaffLater } from "../notify"
import { CP_ALERT_KINDS, pushPayloadOf, pushUrlOf, shopText, testPushPayload } from "../payload"
import type { CpAlertKind, CpStaffAlert } from "../payload"

// The alerts' way out: its own spec (notify.unit.spec.ts)
jest.mock("../notify", () => ({ notifyStaffLater: jest.fn() }))

const TENANT = "tenant_01JABCDEFGHJKMNPQRSTVWXYZ"
const REQUEST = "supreq_01JABCDEFGHJKMNPQRSTVWXY"
const SHOP = { name: "Atölye Bıçak", shop_no: "123456" }

describe("pushPayloadOf (adr/0094 Ek 2026-12-11)", () => {
  it.each(Object.keys(CP_ALERT_KINDS) as CpAlertKind[])(
    "words %s from the shop's name and number only",
    (kind) => {
      const alert: CpStaffAlert = { kind, tenant_id: TENANT, request_id: REQUEST, detail: "setup" }
      const payload = pushPayloadOf(alert, SHOP)
      expect(payload.title.length).toBeGreaterThan(0)
      expect(payload.body).toContain("Atölye Bıçak (Mağaza No 123456)")
      expect(payload.url.startsWith("/")).toBe(true)
      expect(payload.tag.length).toBeLessThanOrEqual(64)
      // Never a record id in the words a lock screen shows
      expect(`${payload.title} ${payload.body}`).not.toContain(TENANT)
    }
  )

  it("names the failed run's kind", () => {
    const title = (detail: string) =>
      pushPayloadOf({ kind: "run.failed", tenant_id: TENANT, detail }, SHOP).title
    expect(title("setup")).toBe("Mağaza kurulumu başarısız")
    expect(title("backup")).toBe("Yedekleme başarısız")
    expect(title("upgrade")).toBe("Sürüm güncellemesi başarısız")
    expect(title("stop")).toBe("Mağaza işlemi başarısız")
  })

  it("opens the page of the record", () => {
    expect(pushUrlOf({ kind: "shop.unhealthy", tenant_id: TENANT })).toBe(`/tenants/${TENANT}`)
    expect(pushUrlOf({ kind: "billing.past_due", tenant_id: TENANT })).toBe("/payments")
    expect(pushUrlOf({ kind: "support.shop_reply", tenant_id: TENANT, request_id: REQUEST })).toBe(
      `/support/${REQUEST}`
    )
    // Anything that is not an id never goes into a path
    expect(
      pushUrlOf({ kind: "support.shop_reply", tenant_id: TENANT, request_id: "../../x" })
    ).toBe("/support")
    expect(pushUrlOf({ kind: "run.failed", tenant_id: "//evil.example" })).toBe("/tenants")
  })

  it("leaves out a name that is not clean, and clips a long one", () => {
    expect(shopText({ name: "Kötü‮İsim", shop_no: "123456" })).toBe("Mağaza No 123456")
    expect(shopText({ name: "x".repeat(80), shop_no: "1234567" })).toMatch(/…\s\(Mağaza No/)
    expect(shopText(null)).toBe("Bir mağaza")
  })

  it("has a test push of its own", () => {
    expect(testPushPayload()).toMatchObject({ url: "/account", tag: "cp-push-test" })
  })
})

describe("billingAlertsOf", () => {
  const day = (
    from: "active" | "past_due" | "restricted",
    status: "active" | "past_due" | "restricted",
    move: { moved: boolean; to: "active" | "restricted" } = { moved: false, to: "active" }
  ) => ({ advanced: { status: { from, to: status } }, move: { ...move, status } })

  it("raises an overdue payment on the day it falls overdue, once", () => {
    expect(billingAlertsOf(day("active", "past_due"))).toEqual(["billing.past_due"])
    expect(billingAlertsOf(day("past_due", "past_due"))).toEqual([])
    expect(billingAlertsOf(day("active", "active"))).toEqual([])
  })

  it("raises a restriction when the shop has just been restricted", () => {
    expect(
      billingAlertsOf(day("past_due", "restricted", { moved: true, to: "restricted" }))
    ).toEqual(["billing.restricted"])
    expect(billingAlertsOf(day("restricted", "active", { moved: true, to: "active" }))).toEqual([])
  })

  it("hands each alert off without waiting on push services (PR #740 review İ4)", () => {
    const container = { resolve: jest.fn() }
    // Typed `void`: nothing to wait on
    notifyBillingMoves(
      container,
      TENANT,
      day("past_due", "restricted", { moved: true, to: "restricted" })
    )

    expect(notifyStaffLater).toHaveBeenCalledWith(container, {
      kind: "billing.restricted",
      tenant_id: TENANT,
    })
  })
})
