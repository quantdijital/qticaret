import type { LayoutDocument } from "../../../lib/storefront/layout"
import type { ShopInfoValues } from "../../../lib/shop/tokens"
import { leadFormsIn, leadRefusal, publishedLeadForms } from "../lead-forms"

const edition = jest.fn()
const read = jest.fn()
const texts = jest.fn()
jest.mock("../../storefront/layout-row", () => ({
  layoutEdition: () => edition() as unknown,
  editionKey: (each: { revision: number }) => `revision:${String(each.revision)}`,
}))
jest.mock("../../storefront/layout-published", () => ({
  publishedRead: () => read() as unknown,
}))
jest.mock("../../storefront/layout-texts", () => ({
  publishedLayoutTexts: (_: unknown, locale: string) => texts(locale) as unknown,
}))
jest.mock("../../shop/info-values", () => ({
  shopInfoValues: () => Promise.resolve({ mağaza_adı: "Bıçakçı" }),
}))
// Another language's design: its texts put in by section id (the real rule is tested on its own)
jest.mock("../../../lib/storefront/layout-texts-localize", () => ({
  localizedLayout: (doc: LayoutDocument, given: Record<string, Record<string, string>>) => ({
    document: {
      ...doc,
      pages: doc.pages.map((page) => ({
        ...page,
        sections: page.sections.map((section) => {
          const own = given[section.id]
          return own ? { ...section, services: Object.values(own) } : section
        }),
      })),
    },
  }),
}))

const values = { mağaza_adı: "Bıçakçı" } as unknown as ShopInfoValues

const contact = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  type: "contact",
  visible: true,
  form: "on",
  imprint: "on",
  ...more,
})

const design = (...sections: Record<string, unknown>[]) =>
  ({ pages: [{ page_id: "cnt_1", sections }] }) as unknown as LayoutDocument

describe("leadFormsIn (security review 2026-12-01, D1/D2)", () => {
  it("finds no lead form in a plain contact section, a hidden one or one without its form", () => {
    expect(
      leadFormsIn(
        [
          design(
            contact("iletisim01"),
            contact("iletisim02", { purpose: "demo", visible: false }),
            contact("iletisim03", { purpose: "quote", form: "off" })
          ),
        ],
        values
      )
    ).toEqual({ demo: false, quote: false, services: null })
  })

  it("lists a quote form's services as printed, the shop's details in place", () => {
    const forms = leadFormsIn(
      [design(contact("teklif0001", { purpose: "quote", services: ["{mağaza_adı}  kurulumu"] }))],
      values
    )
    expect(forms).toMatchObject({ demo: false, quote: true })
    expect([...(forms.services ?? [])]).toEqual(["Bıçakçı kurulumu"])
  })

  it("takes any service when a quote form has no list", () => {
    const forms = leadFormsIn(
      [
        design(
          contact("teklif0001", { purpose: "quote", services: ["Kurulum"] }),
          contact("teklif0002", { purpose: "quote" }),
          contact("demo000001", { purpose: "demo" })
        ),
      ],
      values
    )
    expect(forms).toEqual({ demo: true, quote: true, services: null })
  })
})

describe("leadRefusal", () => {
  const forms = { demo: false, quote: true, services: new Set(["Kurulum"]) }

  it("refuses a subject no form shows", () => {
    expect(leadRefusal(forms, "demo", null)).toBe("contact_messages.lead_form_unknown")
  })

  it("refuses a service the forms do not offer, takes one they do or none", () => {
    expect(leadRefusal(forms, "quote", "Başka iş")).toBe("contact_messages.service_unknown")
    expect(leadRefusal(forms, "quote", " Kurulum ")).toBeNull()
    expect(leadRefusal(forms, "quote", null)).toBeNull()
    expect(leadRefusal({ ...forms, services: null }, "quote", "Ne olursa")).toBeNull()
  })
})

describe("publishedLeadForms", () => {
  const container = {} as never

  beforeEach(() => {
    edition.mockReset()
    read.mockReset()
    texts.mockReset()
  })

  it("has none before a design is published, reading no document", async () => {
    edition.mockResolvedValue({ id: "l", revision: 0, published: false, published_at: null })
    expect(await publishedLeadForms(container)).toEqual({
      demo: false,
      quote: false,
      services: null,
    })
    expect(read).not.toHaveBeenCalled()
  })

  it("takes another language's services too, read once per revision", async () => {
    edition.mockResolvedValue({ id: "l", revision: 7, published: true, published_at: "x" })
    read.mockResolvedValue({
      document: design(contact("teklif0001", { purpose: "quote", services: ["Kurulum"] })),
      text_at: {},
    })
    texts.mockImplementation(() => Promise.resolve({ teklif0001: { "services.0": "Setup" } }))
    const forms = await publishedLeadForms(container)
    expect([...(forms.services ?? [])].sort()).toEqual(["Kurulum", "Setup"])
    await publishedLeadForms(container)
    expect(read).toHaveBeenCalledTimes(1)
  })
})
