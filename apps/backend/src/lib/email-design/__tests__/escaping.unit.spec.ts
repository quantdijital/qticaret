import { emailBrandOf, EMAIL_DESIGN_DEFAULTS } from "../brand"
import type { DesignInput, ResolvedBlock } from "../mjml"
import { renderDesign } from "../render"

/**
 * Security review (PR #572, ORTA): every value goes into the MJML escaped,
 * and MJML's parser decodes entities; what it writes back must still be one
 * attribute per value, never a new one (`alt='x" onerror="…'`).
 */

const NASTY = `x" onerror="alert(1)" a='b' <img src=y> & z`
const NASTY_URL = `https://cdn.example/a.jpg?q="><svg onload=alert(1)>&x='y'`
// What `linkable` lets through: the quote and ampersand a URL may hold
const ODD_URL = `https://shop.example/a?x='onmouseover='alert(1)&y=&quot;z`

const brand = emailBrandOf(
  {
    shopName: `Shop" onclick="alert(1)`,
    logoUrl: `https://cdn.example/logo.png?"onload="alert(1)`,
    color: "#2f6feb",
    contactEmail: null,
    contactPhone: null,
  },
  EMAIL_DESIGN_DEFAULTS
)

const blocks: ResolvedBlock[] = [
  { kind: "header", align: "left" },
  { kind: "image", src: NASTY_URL, alt: NASTY, href: `https://shop.example/?a="b'<c>&d` },
  {
    kind: "button",
    label: NASTY,
    href: `https://shop.example/?x="onmouseover="alert(1)`,
    align: "left",
  },
  {
    kind: "products",
    columns: 1,
    cards: [{ title: NASTY, url: NASTY_URL, image: NASTY_URL, price: NASTY, before: null }],
  },
  { kind: "image", src: ODD_URL, alt: NASTY, href: ODD_URL },
  { kind: "button", label: NASTY, href: ODD_URL, align: "center" },
  {
    kind: "products",
    columns: 2,
    cards: [{ title: NASTY, url: ODD_URL, image: ODD_URL, price: null, before: null }],
  },
  { kind: "text", parts: [{ type: "p", runs: [{ text: NASTY, href: ODD_URL }] }] },
  { kind: "social", align: "left", links: [{ label: NASTY, url: NASTY_URL }] },
  { kind: "social", align: "left", links: [{ label: NASTY, url: ODD_URL }] },
  { kind: "footer" },
]

const input: DesignInput = {
  subject: NASTY,
  preheader: NASTY,
  lang: "tr",
  brand,
  blocks,
  footer: { lines: [NASTY], unsubscribe: { label: NASTY, url: ODD_URL } },
}

/** Every start tag's attributes as the HTML tokeniser reads them (quoted, or bare). */
function attributes(html: string): { tag: string; names: string[]; values: string[] }[] {
  const tags: { tag: string; names: string[]; values: string[] }[] = []
  const tag =
    /<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g
  const attr = /\s+([^\s"'<>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g
  for (const match of html.matchAll(tag)) {
    const names: string[] = []
    const values: string[] = []
    for (const each of (match[2] ?? "").matchAll(attr)) {
      names.push((each[1] ?? "").toLowerCase())
      values.push(each[2] ?? "")
    }
    tags.push({ tag: (match[1] ?? "").toLowerCase(), names, values })
  }
  return tags
}

describe("email design escaping (mjml output)", () => {
  let html = ""

  beforeAll(async () => {
    html = (await renderDesign(input)).html
  })

  it("adds no event handler attribute anywhere", () => {
    const names = attributes(html).flatMap((each) => each.names)
    expect(names.some((name) => name.startsWith("on"))).toBe(false)
    expect(names).not.toContain("a")
  })

  it("keeps the shop's alt text in one alt attribute, quotes escaped", () => {
    const images = attributes(html).filter((each) => each.tag === "img")
    expect(images.length).toBeGreaterThan(0)
    for (const image of images) {
      expect(image.names.filter((name) => name === "alt")).toHaveLength(1)
      expect(image.names.filter((name) => name === "src")).toHaveLength(1)
    }
    expect(html).not.toMatch(/alt="x"/)
    expect(html).toContain("x&quot; onerror=")
  })

  it("writes no raw tag from a value (no <img src=y>, no <svg>)", () => {
    expect(html).not.toMatch(/<img src=y>/i)
    expect(html).not.toMatch(/<svg/i)
    const tags = new Set(attributes(html).map((each) => each.tag))
    expect(tags.has("svg")).toBe(false)
  })

  it("keeps every link one href, no breakout", () => {
    const anchors = attributes(html).filter((each) => each.tag === "a")
    expect(anchors.length).toBeGreaterThan(0)
    for (const anchor of anchors) {
      expect(anchor.names.filter((name) => name === "href")).toHaveLength(1)
      expect(anchor.names.every((name) => !name.startsWith("on"))).toBe(true)
    }
    // mj-button, mj-image and the text's own links: the quote stays an entity inside the value
    const escaped = `href="https://shop.example/a?x=&apos;onmouseover=&apos;alert(1)&amp;y=&amp;quot;z"`
    expect(html.split(escaped).length - 1).toBeGreaterThanOrEqual(6)
  })
})
