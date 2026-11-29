import { currentMessageLocale, withMessageLocale } from "../locale"
import { MESSAGE_TEMPLATES } from "../templates"
import type { Brand, MessageTemplate } from "../templates"
import { MESSAGE_TEXTS_EN_ALL, MESSAGE_TEXTS_TR, messageText } from "../texts"

/** docs/24 §3 E (E2): every customer message has its English, and an English render says no Turkish. */

const brand: Brand = {
  shopName: "Example Shop",
  logoUrl: null,
  color: "#2f6feb",
  contactEmail: "help@shop.example",
  contactPhone: "+905321234567",
  storefrontUrl: "https://shop.example",
}

// The team's own alerts: the panel is Turkish (docs/24 §3 A)
const isStaffKey = (key: string) =>
  key.startsWith("staff") ||
  key.startsWith("smtp_test") ||
  key.startsWith("footer.staff") ||
  key.startsWith("footer.smtp_test")

const customerKeys = Object.keys(MESSAGE_TEXTS_TR).filter((key) => !isStaffKey(key))

const valuesOf = (text: string) =>
  [...text.matchAll(/\{\{(\w+)\}\}/g)].map(([, name]) => name).sort()

describe("English message table", () => {
  it("has every customer key, with the same values to fill", () => {
    const missing = customerKeys.filter((key) => MESSAGE_TEXTS_EN_ALL[key] === undefined)
    expect(missing).toEqual([])
    for (const key of customerKeys) {
      expect([key, valuesOf(MESSAGE_TEXTS_EN_ALL[key] ?? "")]).toEqual([
        key,
        valuesOf(MESSAGE_TEXTS_TR[key] ?? ""),
      ])
    }
  })

  it("has no key the Turkish catalog lacks, and none of the team's", () => {
    const extra = Object.keys(MESSAGE_TEXTS_EN_ALL).filter(
      (key) => MESSAGE_TEXTS_TR[key] === undefined || isStaffKey(key)
    )
    expect(extra).toEqual([])
  })
})

describe("withMessageLocale", () => {
  it("reads texts in its language inside, Turkish outside", () => {
    expect(currentMessageLocale()).toBe("tr")
    expect(withMessageLocale("en", () => messageText("order.total"))).toBe("Total")
    expect(withMessageLocale("en", () => currentMessageLocale())).toBe("en")
    expect(messageText("order.total")).toBe("Toplam")
  })

  it("keeps the team's Turkish alerts readable in an English render", () => {
    expect(withMessageLocale("en", () => messageText("staff.customer"))).toBe("Müşteri")
  })
})

// The Turkish catalog's own words, long enough to mean something on their own
const turkishFragments = customerKeys
  .flatMap((key) => (MESSAGE_TEXTS_TR[key] ?? "").split(/\{\{\w+\}\}/))
  .map((part) => part.trim())
  .filter((part) => part.length >= 12)

const customerTemplates = (Object.values(MESSAGE_TEMPLATES) as MessageTemplate<unknown>[]).filter(
  (template) => !template.name.startsWith("staff.")
)

describe.each(customerTemplates.map((template) => [template.name, template] as const))(
  "English %s",
  (_name, template) => {
    it("renders each channel in English, with no Turkish sentence left", () => {
      for (const channel of template.channels) {
        const said =
          channel === "email"
            ? withMessageLocale("en", () => template.email?.(template.sample, brand))
            : {
                subject: "",
                html: "",
                text: withMessageLocale("en", () => template.sms?.(template.sample, brand)) ?? "",
              }
        expect(said).toBeDefined()
        const text = `${said?.subject ?? ""}\n${said?.text ?? ""}`
        expect(turkishFragments.filter((fragment) => text.includes(fragment))).toEqual([])
        if (channel === "email") {
          expect(said?.html).toContain('<html lang="en">')
          // A campaign's and an announcement's subject is the shop's own, written per send
          if (!template.name.startsWith("marketing.")) {
            const turkish = template.email?.(template.sample, brand)
            expect(said?.subject).not.toBe(turkish?.subject)
          }
        }
      }
    })
  }
)
