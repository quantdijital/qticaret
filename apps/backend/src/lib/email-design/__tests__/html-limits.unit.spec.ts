import { emailBrandOf, EMAIL_DESIGN_DEFAULTS } from "../brand"
import { EMAIL_HTML_LIMITS, emailHtmlImages, htmlDepth, sanitizeEmailHtml } from "../html"
import { cleanEmailHtml } from "../html-clean"
import type * as Cleaner from "../html-clean"
import { cleanInlineStyle } from "../html-css"
import { renderDesign } from "../render"
import { resolveDesign } from "../resolve"
import type { DesignLookups } from "../resolve"
import { emailDesign, ensureFooter } from "../schema"

// The real cleaner, watched: a stored block drawn again is not parsed again
jest.mock("../html-clean", () => {
  const actual = jest.requireActual<typeof Cleaner>("../html-clean")
  return { ...actual, cleanEmailHtml: jest.fn(actual.cleanEmailHtml) }
})

/** The HTML block's limits and the security review's findings (PR #619). */

const doc = (blocks: unknown[]) => ({ type: "email", version: 1, blocks })
const html = (code: string, id = "raw1") => ({ kind: "html", id, code })
const clean = (code: string) => sanitizeEmailHtml(code).html
const messages = (value: unknown) =>
  emailDesign.safeParse(value).error?.issues.map((issue) => issue.message) ?? []

describe("an e-mail's HTML limits", () => {
  it("takes at most two HTML blocks", () => {
    expect(emailDesign.safeParse(doc([html("<p>a</p>"), html("<p>b</p>", "raw2")])).success).toBe(
      true
    )
    expect(
      messages(doc([html("<p>a</p>"), html("<p>b</p>", "raw2"), html("<p>c</p>", "raw3")]))
    ).toContain("email_design.too_many_html_blocks")
  })

  it("takes at most 40 KB of HTML in all, and parses none past it", () => {
    // Each block at its own limit (20 KB): two of them fill the e-mail's 40 KB
    const full = `<p>${"a".repeat(EMAIL_HTML_LIMITS.totalBytes / 2 - 7)}</p>`
    expect(emailDesign.safeParse(doc([html(full), html(full, "raw2")])).success).toBe(true)
    const third = `<p>${"a".repeat(15 * 1024)}</p>`
    expect(messages(doc([html(third), html(third, "raw2"), html(third, "raw3")]))).toEqual([
      "email_design.too_many_html_blocks",
      "email_design.html_total_too_large",
    ])
  })

  it("parses no code while any limit fails", () => {
    jest.mocked(cleanEmailHtml).mockClear()
    const parsed = emailDesign.safeParse(
      doc([html("<p>x</p>"), html("<p>y</p>", "raw2"), html("<p>z</p>", "raw3")])
    )
    expect(parsed.success).toBe(false)
    expect(cleanEmailHtml).not.toHaveBeenCalled()
  })
})

describe("the HTML block's depth", () => {
  it("counts nesting from the tags alone, void and self-closed elements not", () => {
    expect(htmlDepth("<div><p>a<br><img src=x></p></div>")).toBe(2)
    expect(htmlDepth("<table><tr><td><span/></td></tr></table>")).toBe(3)
    expect(htmlDepth("text only")).toBe(0)
  })

  it("refuses more than 64 levels before it is parsed, and draws nothing of it", () => {
    const deep = (levels: number) => `${"<div>".repeat(levels)}a${"</div>".repeat(levels)}`
    expect(emailDesign.safeParse(doc([html(deep(EMAIL_HTML_LIMITS.depth))])).success).toBe(true)
    expect(messages(doc([html(deep(EMAIL_HTML_LIMITS.depth + 1))]))).toEqual([
      "email_design.html_too_deep",
    ])
    expect(clean(deep(500))).toBe("")
  })
})

describe("CSS that hides or slides words", () => {
  it("drops a negative margin, display:none, faint opacity and tiny type", () => {
    expect(cleanInlineStyle("margin:-40px 0;color:red")).toBe("color:red")
    expect(cleanInlineStyle("margin-top:-1em")).toBeNull()
    expect(cleanInlineStyle("margin:0 auto")).toBe("margin:0 auto")
    expect(cleanInlineStyle("display:none")).toBeNull()
    expect(cleanInlineStyle("display:block")).toBe("display:block")
    expect(cleanInlineStyle("opacity:0.1")).toBeNull()
    expect(cleanInlineStyle("opacity:10%")).toBeNull()
    expect(cleanInlineStyle("opacity:0.5")).toBe("opacity:0.5")
    expect(cleanInlineStyle("font-size:1px")).toBeNull()
    expect(cleanInlineStyle("font-size:0")).toBeNull()
    expect(cleanInlineStyle("font:bold 2px/1 Arial")).toBeNull()
    expect(cleanInlineStyle("font-size:14px")).toBe("font-size:14px")
    expect(cleanInlineStyle("font:bold 14px/1.4 Arial")).toBe("font:bold 14px/1.4 Arial")
  })

  it("drops a zero height whose overflow is hidden, with the overflow", () => {
    expect(cleanInlineStyle("max-height:0;overflow:hidden;color:red")).toBe("color:red")
    expect(cleanInlineStyle("height:0px;overflow:hidden")).toBeNull()
    expect(cleanInlineStyle("max-height:200px;overflow:hidden")).toBe(
      "max-height:200px;overflow:hidden"
    )
    expect(cleanInlineStyle("max-height:0")).toBe("max-height:0")
  })
})

describe("addresses in the HTML block", () => {
  const brand = emailBrandOf(
    { shopName: "Mağaza", logoUrl: null, color: "#2f6feb", contactEmail: null, contactPhone: null },
    EMAIL_DESIGN_DEFAULTS
  )
  const lookups: DesignLookups = {
    link: (href) => href,
    fill: (text) => text,
    products: new Map(),
    coupons: new Map(),
    social: [],
    couponLabel: "İndirim kodu",
  }

  it("writes a link as the URL parser does: no raw angle bracket closes the markup", async () => {
    const code = '<a href="https://x/</mj-text><mj-raw>">a</a>'
    const out = clean(code)
    expect(out).toBe('<a href="https://x/%3C/mj-text%3E%3Cmj-raw%3E">a</a>')
    const stored = ensureFooter(emailDesign.parse(doc([html(code)])))
    const rendered = await renderDesign({
      subject: "s",
      preheader: "",
      lang: "tr",
      brand,
      blocks: resolveDesign(stored, lookups),
      footer: { lines: [], unsubscribe: null },
    })
    expect(rendered.html).not.toMatch(/<mj-raw|<\/mj-text>/)
    expect(rendered.html).toContain('href="https://x/%3C/mj-text%3E%3Cmj-raw%3E"')
  })

  it("keeps a shop path a path, and an address in a picture normalized", () => {
    expect(clean('<a href="/kis?a=1&amp;b=2">a</a>')).toBe('<a href="/kis?a=1&amp;b=2">a</a>')
    expect(clean('<img src="https://CDN.example/a.jpg">')).toBe(
      '<img src="https://cdn.example/a.jpg">'
    )
  })

  it("lists the pictures kept, for the save's media check", () => {
    expect(
      emailHtmlImages(
        '<img src="https://cdn.example/a.jpg"><img src="http://t.example/p.gif"><img src="data:image/png;base64,iVBO">'
      )
    ).toEqual(["https://cdn.example/a.jpg", "data:image/png;base64,iVBO"])
  })

  it("fills a stored block's links without parsing it again", () => {
    const stored = clean('<p><a href="/kis">Kış</a> <a href="https://site.example/">Site</a></p>')
    jest.mocked(cleanEmailHtml).mockClear()
    const drawn = sanitizeEmailHtml(stored, (href) =>
      href.startsWith("/") ? `https://magaza.example${href}?u="1"` : null
    )
    expect(cleanEmailHtml).not.toHaveBeenCalled()
    expect(drawn.html).toBe(
      '<p><a href="https://magaza.example/kis?u=&quot;1&quot;">Kış</a> <a>Site</a></p>'
    )
    expect(drawn.text).toBe("Kış Site")
  })
})
