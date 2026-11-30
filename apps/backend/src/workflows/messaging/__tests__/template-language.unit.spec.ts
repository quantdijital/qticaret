import { checkOwnTexts } from "../../../lib/messaging/editable/check"
import { editableTemplate } from "../../../lib/messaging/editable/registry"
import { withMessageLocale } from "../../../lib/messaging/locale"
import { messageTranslationLocaleOf, requestMessageLocaleOf } from "../../../lib/messaging/locale"
import { MESSAGE_TEMPLATES } from "../../../lib/messaging/templates"
import type { Brand } from "../../../lib/messaging/templates"
import type { TemplateTextRow } from "../../../modules/messaging/types"
import { sendDesignFrom, sendTextsFrom } from "../template-language"

const row = (over: Partial<TemplateTextRow>): TemplateTextRow => ({
  template: "order.placed",
  locale: "tr",
  translation_status: "approved",
  enabled: true,
  subject: null,
  preheader: null,
  heading: null,
  intro: null,
  sms: null,
  updated_by: null,
  ...over,
})

const spec = { required: false }
const turkish = row({ subject: "Siparişiniz bizde" })
const english = row({ locale: "en", subject: "We have your order" })

/** docs/24 E3: which of the shop's words a send in a language uses. */
describe("sendTextsFrom", () => {
  it("sends the Turkish row's words in Turkish, as before", () => {
    expect(sendTextsFrom(spec, "tr", turkish, null)).toEqual({
      off: false,
      own: { subject: "Siparişiniz bizde" },
    })
    expect(sendTextsFrom(spec, "tr", null, null)).toEqual({ off: false, own: {} })
  })

  it("sends the shop's approved English words in English", () => {
    expect(sendTextsFrom(spec, "en", turkish, english).own).toEqual({
      subject: "We have your order",
    })
  })

  it("never puts the Turkish words into an English send", () => {
    expect(sendTextsFrom(spec, "en", turkish, null).own).toEqual({})
    // A row of another language is not this one's
    expect(sendTextsFrom(spec, "en", turkish, turkish).own).toEqual({})
  })

  it("sends the standard English while the English words are not approved", () => {
    for (const status of ["draft", "pending_review"] as const) {
      const unapproved = row({ ...english, translation_status: status })
      expect(sendTextsFrom(spec, "en", turkish, unapproved).own).toEqual({})
    }
  })

  it("reads the switch from the Turkish row in every language", () => {
    const off = row({ enabled: false })
    expect(sendTextsFrom(spec, "tr", off, null).off).toBe(true)
    expect(sendTextsFrom(spec, "en", off, row({ ...english, enabled: true })).off).toBe(true)
    expect(sendTextsFrom(spec, "en", null, row({ ...english, enabled: false })).off).toBe(false)
    expect(sendTextsFrom({ required: true }, "en", off, english).off).toBe(false)
  })
})

const brand: Brand = {
  shopName: "Example Shop",
  logoUrl: null,
  color: "#2f6feb",
  contactEmail: "help@shop.example",
  contactPhone: null,
  storefrontUrl: "https://shop.example",
}

describe("an English draft's check", () => {
  const found = editableTemplate("order.placed")
  if (!found) {
    throw new Error("order.placed is editable")
  }
  const template = found
  const sample = MESSAGE_TEMPLATES["order.placed"].sample

  it("keeps nothing for the standard English sent back unchanged", () => {
    const standard = withMessageLocale("en", () =>
      checkOwnTexts(
        template,
        { subject: "We've received your order (#{sipariş_no})" },
        null,
        sample,
        brand
      )
    )
    expect(standard.subject).toBeNull()
  })

  it("keeps the shop's own English words", () => {
    const own = withMessageLocale("en", () =>
      checkOwnTexts(template, { subject: "Thanks for order {sipariş_no}" }, null, sample, brand)
    )
    expect(own.subject).toBe("Thanks for order {sipariş_no}")
  })
})

/** The `?locale=` a panel read or a storefront request names, and a path's `:locale`. */
describe("request languages", () => {
  it("is Turkish without one, and a storefront language the catalog writes in", () => {
    expect(requestMessageLocaleOf(undefined)).toBe("tr")
    expect(requestMessageLocaleOf("")).toBe("tr")
    expect(requestMessageLocaleOf("tr")).toBe("tr")
    expect(requestMessageLocaleOf("en")).toBe("en")
  })

  it("refuses anything else rather than guess", () => {
    for (const value of ["de", "EN", "en-US", ["en"], 1]) {
      expect(() => requestMessageLocaleOf(value)).toThrow("translation.locale_invalid")
    }
  })

  it("takes only another language as a translation's path, never Turkish", () => {
    expect(messageTranslationLocaleOf("en")).toBe("en")
    expect(() => messageTranslationLocaleOf("tr")).toThrow("translation.locale_is_source")
    expect(() => messageTranslationLocaleOf("fr")).toThrow("translation.locale_invalid")
  })
})

/** docs/27 M3: which saved e-mail layout a send in a language uses (adr/0089). */
describe("sendDesignFrom", () => {
  const layout = { type: "email", version: 1, blocks: [] }
  const englishLayout = { type: "email", version: 1, blocks: [{ kind: "divider", id: "en01" }] }

  it("draws a Turkish send with the Turkish row's layout, none with none", () => {
    expect(sendDesignFrom("tr", row({ body: layout }), null)).toBe(layout)
    expect(sendDesignFrom("tr", row({}), null)).toBeNull()
    expect(sendDesignFrom("tr", null, null)).toBeNull()
  })

  it("draws another language with its own row's layout", () => {
    const own = row({ locale: "en", body: englishLayout, translation_status: "draft" })
    expect(sendDesignFrom("en", row({ body: layout }), own)).toBe(englishLayout)
  })

  it("falls back to the classic layout, never the Turkish one, when the language has none", () => {
    expect(sendDesignFrom("en", row({ body: layout }), null)).toBeNull()
    expect(sendDesignFrom("en", row({ body: layout }), row({ locale: "en" }))).toBeNull()
  })
})
