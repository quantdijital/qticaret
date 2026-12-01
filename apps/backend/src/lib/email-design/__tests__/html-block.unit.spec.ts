import { measureHtml } from "../../email-metrics/rewrite"
import { emailBrandOf, EMAIL_DESIGN_DEFAULTS } from "../brand"
import { EMAIL_HTML_MAX_BYTES, sanitizeEmailHtml } from "../html"
import { cleanInlineStyle } from "../html-css"
import { renderDesign } from "../render"
import { resolveDesign } from "../resolve"
import type { DesignLookups } from "../resolve"
import { emailDesign, ensureFooter, hasContent } from "../schema"
import { parseTransactionalDesign } from "../transactional"

/** The HTML block (docs/27): cleaned by an allow list at save and where it is drawn. */

const doc = (blocks: unknown[]) => ({ type: "email", version: 1, blocks })
const html = (code: string) => ({ kind: "html", id: "raw1", code })
const clean = (code: string) => sanitizeEmailHtml(code).html

const lookups: DesignLookups = {
  link: (href) => (href.startsWith("/") ? `https://magaza.example${href}?utm_campaign=kis` : href),
  fill: (text) => text,
  products: new Map(),
  coupons: new Map(),
  social: [],
  couponLabel: "İndirim kodu",
}

describe("the HTML block's cleaner", () => {
  it("strips scripts, handlers, frames, forms and script links", () => {
    const out = clean(
      [
        '<p onclick="alert(1)">Merhaba</p><script>alert(1)</script>',
        '<img src="https://cdn.example/a.jpg" onerror="alert(1)" alt="a">',
        '<a href="javascript:alert(1)">kötü</a><a href="JaVaScRiPt:alert(1)">x</a>',
        '<iframe src="https://evil.example"></iframe><object data="x"></object><embed src="x">',
        '<form action="https://evil.example"><input name="kart"><button>Gönder</button></form>',
        '<meta http-equiv="refresh" content="0;url=https://evil.example"><base href="https://evil.example/">',
        '<link rel="stylesheet" href="https://evil.example/a.css"><style>body{color:red}</style>',
        "<svg><script>alert(1)</script></svg><math><mi>x</mi></math>",
      ].join("")
    )
    expect(out).not.toMatch(/script|onerror|onclick|javascript|iframe|object|embed|form|input/i)
    expect(out).not.toMatch(/meta|refresh|base|<link|stylesheet|<style|svg|math|Gönder|kart/i)
    expect(out).toContain("<p>Merhaba</p>")
    expect(out).toContain('<img src="https://cdn.example/a.jpg" alt="a">')
    expect(out).toContain("<a>kötü</a>")
  })

  it("keeps a safe table with its layout attributes and inline style", () => {
    const table =
      '<table width="100%" cellpadding="0" cellspacing="0" border="0" role="presentation">' +
      '<tbody><tr><td align="center" bgcolor="#ffffff" style="padding:12px;color:#111827;font-family:\'Courier New\', monospace">' +
      '<a href="https://magaza.example/kis" target="_blank">Kış</a></td></tr></tbody></table>'
    expect(clean(table)).toBe(table)
  })

  it("rebuilds inline CSS: no url(), expression, escape or at-rule", () => {
    expect(cleanInlineStyle("color:red;background:url(https://evil.example/x)")).toBe("color:red")
    expect(cleanInlineStyle("width:expression(alert(1))")).toBeNull()
    expect(cleanInlineStyle("color:\\72 ed")).toBeNull()
    expect(cleanInlineStyle("position:fixed;top:0")).toBeNull()
    expect(clean('<p style="background-image:url(https://t.example/p.gif)">a</p>')).toBe("<p>a</p>")
  })

  it("takes https and the shop's paths as links, https and inline rasters as pictures", () => {
    expect(clean('<a href="http://magaza.example/">a</a>')).toBe("<a>a</a>")
    expect(clean('<a href="https://x.example/?n={ad}">a</a>')).toBe("<a>a</a>")
    expect(clean('<a href="/kis">a</a>')).toBe('<a href="/kis">a</a>')
    expect(clean('<img src="data:image/svg+xml;base64,PHN2Zz4=">')).toBe("<img>")
    expect(clean('<img src="data:text/html;base64,PHNjcmlwdD4=">')).toBe("<img>")
    expect(clean('<img src="data:image/png;base64,iVBORw0KGgo=">')).toBe(
      '<img src="data:image/png;base64,iVBORw0KGgo=">'
    )
    expect(clean('<img src="http://cdn.example/a.jpg">')).toBe("<img>")
  })

  it("draws nothing past its size limit", () => {
    expect(sanitizeEmailHtml(`<p>${"a".repeat(EMAIL_HTML_MAX_BYTES)}</p>`).html).toBe("")
  })
})

describe("the HTML block in a document", () => {
  it("stores the cleaned code and counts as content", () => {
    const parsed = emailDesign.parse(doc([html('<p onmouseover="x()">Kış <b>indirimi</b></p>')]))
    expect(parsed.blocks[0]).toEqual({
      kind: "html",
      id: "raw1",
      code: "<p>Kış <b>indirimi</b></p>",
    })
    expect(hasContent(parsed)).toBe(true)
    expect(hasContent(emailDesign.parse(doc([html("<script>x()</script>")])))).toBe(false)
  })

  it("refuses code past 20 KB and an unknown field", () => {
    const big = emailDesign.safeParse(doc([html("a".repeat(EMAIL_HTML_MAX_BYTES + 1))]))
    expect(big.success).toBe(false)
    expect(big.error?.issues[0]?.message).toBe("email_design.html_too_large")
    expect(emailDesign.safeParse(doc([{ ...html("<p>a</p>"), html: "x" }])).success).toBe(false)
  })

  it("is refused in a transactional body", () => {
    const body = doc([
      { kind: "header", id: "head1" },
      html("<p>a</p>"),
      { kind: "footer", id: "foot1" },
    ])
    expect(() => parseTransactionalDesign(body, [])).toThrow(
      "email_design.html_block_transactional"
    )
  })
})

describe("the HTML block drawn", () => {
  const brand = emailBrandOf(
    { shopName: "Mağaza", logoUrl: null, color: "#2f6feb", contactEmail: null, contactPhone: null },
    EMAIL_DESIGN_DEFAULTS
  )

  it("cleans a stored block again, links made absolute and then counted", async () => {
    // As if stored before the cleaner: what is drawn is cleaned anyway
    const stored = ensureFooter({
      type: "email" as const,
      version: 1 as const,
      blocks: [
        {
          kind: "html" as const,
          id: "raw1",
          code: '<table><tr><td><a href="/kis" onclick="x()">Kış</a><script>x()</script> <a href="https://site.example/a">Site</a></td></tr></table>',
        },
      ],
    })
    const blocks = resolveDesign(stored, lookups)
    expect(blocks[0]).toMatchObject({ kind: "html", text: "Kış Site" })
    const rendered = await renderDesign({
      subject: "Kış",
      preheader: "",
      lang: "tr",
      brand,
      blocks,
      footer: { lines: [], unsubscribe: null },
    })
    expect(rendered.html).not.toMatch(/<script|onclick|x\(\)/)
    expect(rendered.html).toContain('href="https://magaza.example/kis?utm_campaign=kis"')
    expect(rendered.text).toContain("Kış Site")
    expect(rendered.bytes).toBe(Buffer.byteLength(rendered.html, "utf8"))

    const measured = measureHtml(rendered.html, {
      open: "https://api.example/o",
      click: (url) => `https://api.example/c?u=${encodeURIComponent(url)}`,
      keep: [],
    })
    expect(measured).toContain(
      `href="https://api.example/c?u=${encodeURIComponent("https://magaza.example/kis?utm_campaign=kis")}"`
    )
    expect(measured).toContain(
      `href="https://api.example/c?u=${encodeURIComponent("https://site.example/a")}"`
    )
  })
})
