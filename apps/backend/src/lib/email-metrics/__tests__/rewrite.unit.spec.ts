import { measureHtml, unescapeAttribute } from "../rewrite"

const measuring = (keep: string[] = []) => ({
  open: "https://api.example/email-track/open?t=OPEN",
  click: (url: string) => `https://api.example/email-track/click?u=${encodeURIComponent(url)}`,
  keep,
})

describe("a marketing e-mail made measurable (docs/27 M5)", () => {
  it("leads http(s) links through the redirect, their escaped form undone first", () => {
    const html = `<html><body><a href="https://shop.example/a?x=1&amp;y=2">A</a></body></html>`
    const out = measureHtml(html, measuring())
    expect(out).toContain(
      `href="https://api.example/email-track/click?u=${encodeURIComponent("https://shop.example/a?x=1&y=2")}"`
    )
    expect(out).not.toContain(`href="https://shop.example/a`)
  })

  it("keeps the way out, mail and phone links, and relative ones as they are", () => {
    const leave = "https://shop.example/abonelik/cik?t=abc&z=1"
    const html =
      `<body><a href="https://shop.example/abonelik/cik?t=abc&amp;z=1">Çık</a>` +
      `<a href="mailto:a@b.c">M</a><a href="tel:+90">T</a><a href="/yol">R</a><a href="#">H</a></body>`
    const out = measureHtml(html, measuring([leave]))
    expect(out).toContain(`href="https://shop.example/abonelik/cik?t=abc&amp;z=1"`)
    expect(out).toContain(`href="mailto:a@b.c"`)
    expect(out).toContain(`href="tel:+90"`)
    expect(out).toContain(`href="/yol"`)
    expect(out).toContain(`href="#"`)
    expect(out).not.toContain("email-track/click")
  })

  it("reads single-quoted links and leaves image sources alone", () => {
    const html = `<body><a href='https://shop.example/b'>B</a><img src="https://cdn.example/i.png"></body>`
    const out = measureHtml(html, measuring())
    expect(out).toContain(`href='https://api.example/email-track/click?u=`)
    expect(out).toContain(`src="https://cdn.example/i.png"`)
  })

  it("puts one pixel just before </body>, or at the end without one", () => {
    const out = measureHtml("<html><BODY><p>x</p></BODY></html>", measuring())
    expect(out).toMatch(
      /<img src="https:\/\/api\.example\/email-track\/open\?t=OPEN"[^>]*\/><\/BODY><\/html>$/
    )
    expect(out.match(/email-track\/open/g)).toHaveLength(1)
    expect(measureHtml("<p>x</p>", measuring())).toMatch(/^<p>x<\/p><img /)
  })

  it("puts the pixel before </body> however many dotted capital İ come first", () => {
    // Lower-cased, "İ" is two code units: an index found in a lower-cased copy lands early
    const html = "<html><body><p>İzninizi İptal İçin</p></body></html>"
    const out = measureHtml(html, measuring())
    expect(out).toMatch(/<\/p><img [^>]*\/><\/body><\/html>$/)
    expect(out).not.toContain("<<img")
  })

  it("undoes XML's entities only", () => {
    expect(unescapeAttribute("a&amp;b&quot;c&apos;d&#39;e&lt;f&gt;&nbsp;")).toBe(
      `a&b"c'd'e<f>&nbsp;`
    )
  })

  it("undoes numeric references, decimal and hex, and leaves invalid ones", () => {
    expect(unescapeAttribute("https:&#47;&#x2F;shop.example&#X2f;a&#63;b=1&#x26;c")).toBe(
      "https://shop.example/a?b=1&c"
    )
    expect(unescapeAttribute("&#0;&#xD800;&#x110000;&#x;")).toBe("&#0;&#xD800;&#x110000;&#x;")
  })

  it("reads a link written with numeric references as the client follows it", () => {
    const html = `<a href="https:&#47;&#47;shop.example&#x2F;urun">x</a>`
    expect(measureHtml(html, { open: "o", click: (url) => `c:${url}`, keep: [] })).toContain(
      `href="c:https://shop.example/urun"`
    )
  })
})
