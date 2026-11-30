import { campaignLink } from "../../campaigns/utm"
import { emailBrandOf, EMAIL_DESIGN_DEFAULTS } from "../brand"
import { designMjml } from "../mjml"
import { socialLinks } from "../resolve"
import { emailDesign, isEmailHref, isEmailImage } from "../schema"

/**
 * Security review (PR #572, DÜŞÜK 3 and 4): a picture is https only, also
 * where it is drawn; a `{belirteç}` stays in the text, never in a link,
 * so the recipient's name never reaches another site.
 */

const doc = (blocks: unknown[]) => ({ type: "email", version: 1, blocks })

const linked = (href: string) => ({
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [{ type: "text", text: "bak", marks: [{ type: "link", attrs: { href } }] }],
    },
  ],
})

const refused = (block: unknown) => !emailDesign.safeParse(doc([block])).success

describe("email design links", () => {
  it("takes only an https picture", () => {
    expect(isEmailImage("https://cdn.example/a.jpg")).toBe(true)
    expect(isEmailImage("http://cdn.example/a.jpg")).toBe(false)
    expect(isEmailImage("//cdn.example/a.jpg")).toBe(false)
    expect(isEmailImage("/a.jpg")).toBe(false)
    expect(
      refused({ kind: "image", id: "img1", src: "http://cdn.example/a.jpg", alt: "Bıçak" })
    ).toBe(true)
  })

  it("refuses a {belirteç} in a button, an image's link, its source and a text's link", () => {
    expect(isEmailHref("https://site.example/?n={ad}")).toBe(false)
    expect(isEmailHref("/kis/{ad}")).toBe(false)
    expect(
      refused({ kind: "button", id: "btn1", label: "Al", href: "https://x.example/{ad}" })
    ).toBe(true)
    expect(
      refused({
        kind: "image",
        id: "img1",
        src: "https://cdn.example/a.jpg",
        alt: "Bıçak",
        href: "https://x.example/?n={ad}",
      })
    ).toBe(true)
    expect(
      refused({ kind: "image", id: "img1", src: "https://cdn.example/{ad}.jpg", alt: "Bıçak" })
    ).toBe(true)
    expect(refused({ kind: "text", id: "txt1", doc: linked("https://x.example/?n={ad}") })).toBe(
      true
    )
    expect(refused({ kind: "text", id: "txt1", doc: linked("https://x.example/kis") })).toBe(false)
  })

  it("keeps a {belirteç} in the text itself", () => {
    expect(refused({ kind: "button", id: "btn1", label: "Merhaba {ad}", href: "/kis" })).toBe(false)
    expect(
      refused({ kind: "image", id: "img1", src: "https://cdn.example/a.jpg", alt: "{ad} için" })
    ).toBe(false)
  })

  it("drops a campaign link holding a token, and a social profile holding one", () => {
    expect(campaignLink("https://x.example/?n={ad}", "https://magaza.example", "email", "k")).toBe(
      null
    )
    expect(campaignLink("/kis?n={ad}", "https://magaza.example", "email", "k")).toBe(null)
    expect(socialLinks(["https://instagram.com/m?x={ad}", "https://instagram.com/m"])).toEqual([
      { label: "Instagram", url: "https://instagram.com/m" },
    ])
  })

  it("draws no picture whose stored source is not http(s)", () => {
    const mjml = designMjml({
      subject: "s",
      preheader: "",
      lang: "tr",
      brand: emailBrandOf(
        { shopName: "M", logoUrl: null, color: "#2f6feb", contactEmail: null, contactPhone: null },
        EMAIL_DESIGN_DEFAULTS
      ),
      blocks: [
        { kind: "image", src: "javascript:alert(1)", alt: "a", href: null },
        { kind: "image", src: 'https://cdn.example/a.jpg"x', alt: "b", href: null },
        { kind: "image", src: "https://cdn.example/ok.jpg", alt: "c", href: null },
      ],
      footer: { lines: [], unsubscribe: null },
    })
    expect(mjml).not.toContain("javascript:")
    expect(mjml.match(/<mj-image /g)).toHaveLength(1)
    expect(mjml).toContain("https://cdn.example/ok.jpg")
  })
})
