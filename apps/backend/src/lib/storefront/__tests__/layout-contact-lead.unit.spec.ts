import { hydrateContact } from "../../../workflows/storefront/layout-hydrate-text"
import type { ContactSection } from "../sections/page-text"

// A text without cards: nothing to look up
jest.mock("../../../api/store/content/cards", () => ({
  cardTargets: () =>
    Promise.resolve(jest.requireActual<{ NO_CARDS: unknown }>("../../content").NO_CARDS),
}))

const at = { values: { name: "Bıçakçı" }, images: new Map(), container: {} } as never

const section = (more: Partial<ContactSection> = {}): ContactSection =>
  ({
    id: "iletisim01",
    type: "contact",
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] },
    form: "on",
    imprint: "on",
    ...more,
  }) as ContactSection

/** The contact section's lead form as the storefront reads it (2026-12-01). */
describe("hydrateContact's purpose", () => {
  it("prints a section saved before, or set to a message, as it always did", async () => {
    for (const printed of [
      await hydrateContact(section(), at),
      await hydrateContact(section({ purpose: "contact", services: ["Kurulum"] }), at),
    ]) {
      expect(Object.keys(printed).sort()).toEqual(
        ["form", "headings", "html", "id", "images", "imprint", "type"].sort()
      )
    }
  })

  it("prints a demo's purpose without services, a quote's with them", async () => {
    expect(await hydrateContact(section({ purpose: "demo", services: ["Kurulum"] }), at)).toEqual(
      expect.objectContaining({ purpose: "demo" })
    )
    expect(
      await hydrateContact(section({ purpose: "demo", services: ["Kurulum"] }), at)
    ).not.toHaveProperty("services")
    const quote = await hydrateContact(section({ purpose: "quote", services: ["Kurulum"] }), at)
    expect(quote).toMatchObject({ purpose: "quote" })
    expect(quote).toHaveProperty("services", ["Kurulum"])
  })
})
