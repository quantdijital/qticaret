import { describe, expect, it } from "vitest"
import i18next from "i18next"
import "@/lib/i18n"
import { supportSearch } from "./search"
import { supportReplyAlert } from "./support-alert"

const t = i18next.t.bind(i18next)

describe("the bell's support answer", () => {
  it("names the request and opens its page", () => {
    const alert = supportReplyAlert(t, {
      kind: "support_reply",
      request_id: "supreq_01ABC",
      number: 12,
      subject: "Kapıda ödeme görünmüyor",
    })
    expect(alert?.title).toBe("Destek talebinize yanıt geldi (#12)")
    expect(alert?.description).toBe("Kapıda ödeme görünmüyor")
    expect(alert?.link).toEqual({
      to: "/settings/support/$id",
      search: {},
      params: { id: "supreq_01ABC" },
    })
  })

  it("opens the list for an id it cannot trust, and ignores other alerts", () => {
    expect(supportReplyAlert(t, { kind: "support_reply", request_id: "../x" })?.link).toEqual({
      to: "/settings/support",
      search: {},
      params: {},
    })
    expect(supportReplyAlert(t, { kind: "low_stock" })).toBeNull()
  })

  it("keeps only an id in the address", () => {
    expect(supportSearch({ request: "supreq_1" })).toEqual({ request: "supreq_1" })
    expect(supportSearch({ request: "<x>" })).toEqual({})
    expect(supportSearch({})).toEqual({})
  })
})
