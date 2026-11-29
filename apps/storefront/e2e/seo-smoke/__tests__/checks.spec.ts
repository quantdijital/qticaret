import { describe, expect, it } from "vitest"
import { checkRow, languageOf } from "../checks.ts"
import type { Fetched } from "../checks.ts"
import { hreflangCheck } from "../hreflang.ts"
import { digestOf, pageSeoOf } from "../html.ts"
import { PRODUCT_NAMESPACES, shownParts, turkishTextsOf } from "../shell.ts"
import { diffSnapshots, snapshotEntry } from "../snapshot.ts"

const BASE = new URL("http://127.0.0.1:8200")

interface PageParts {
  lang?: string
  canonical?: string
  hreflang?: [string, string][]
  jsonLd?: string[]
  price?: string
  nonce?: string
  requestId?: string
}

/** A storefront page as Next prints it: nonce'd scripts, flight data, JSON-LD in the body. */
function html(parts: PageParts = {}): string {
  const nonce = parts.nonce ?? "abc"
  const links = (parts.hreflang ?? [])
    .map(([lang, href]) => `<link rel="alternate" hrefLang="${lang}" href="${href}"/>`)
    .join("")
  return [
    `<!DOCTYPE html><html lang="${parts.lang ?? "tr"}"><head><meta charSet="utf-8"/>`,
    `<script src="/_next/a.js" async="" nonce="${nonce}"></script>`,
    `<title>Keten G&#xf6;mlek | Demo</title>`,
    `<meta name="description" content="Keten &amp; pamuk"/><meta name="robots" content="index,follow"/>`,
    parts.canonical ? `<link rel="canonical" href="${parts.canonical}"/>` : "",
    links,
    `<meta property="og:locale" content="tr_TR"/>`,
    `</head><body><main><h1>Keten Gömlek</h1><p>${parts.price ?? "1.250,00 TL"}</p></main>`,
    ...(parts.jsonLd ?? []).map((raw) => `<script type="application/ld+json">${raw}</script>`),
    `<script nonce="${nonce}">self.__next_r="${parts.requestId ?? "r1"}"</script>`,
    `</body></html>`,
  ].join("")
}

const answer = (variant: string, body: string, extra: Partial<Fetched> = {}): Fetched => ({
  variant,
  status: 200,
  location: null,
  link: null,
  vary: "rsc, Accept-Encoding",
  contentLanguage: null,
  html: body,
  ...extra,
})

const PRODUCT_LD = JSON.stringify({
  "@type": "Product",
  offers: { "@type": "Offer", price: "1250.00", priceCurrency: "TRY" },
})

describe("the smoke run's reading of a page", () => {
  it("reads the head's SEO tags and the JSON-LD", () => {
    const seo = pageSeoOf(
      html({
        canonical: "https://magaza.example/urun/keten",
        hreflang: [["tr", "https://magaza.example/urun/keten"]],
        jsonLd: [PRODUCT_LD, "{broken"],
      })
    )
    expect(seo).toMatchObject({
      htmlLang: "tr",
      title: "Keten Gömlek | Demo",
      description: "Keten & pamuk",
      robots: ["index,follow"],
      canonicals: ["https://magaza.example/urun/keten"],
      ogLocale: "tr_TR",
      hreflang: [{ lang: "tr", href: "https://magaza.example/urun/keten" }],
    })
    expect(seo.jsonLd.map((block) => block.ok)).toEqual([true, false])
  })

  it("digests a page the same whatever its nonce and request id, not whatever its text", () => {
    const one = digestOf(html({ nonce: "n1", requestId: "a" }))
    expect(digestOf(html({ nonce: "n2", requestId: "b" }))).toBe(one)
    expect(digestOf(html({ price: "$12.00" }))).not.toBe(one)
  })

  it("knows /en and below as English, everything else as Turkish", () => {
    expect(
      ["/en", "/en/urun/x", "/en?sayfa=2", "/", "/english", "/urun/en"].map(languageOf)
    ).toEqual(["en", "en", "en", "tr", "tr", "tr"])
  })
})

describe("the smoke run's English shell check (K22)", () => {
  /** An `/en/cart` page: its frame in the words given, the shop's Turkish name and menu kept. */
  const cartPage = (words: { title: string; heading: string; skip: string }) =>
    [
      `<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/>`,
      `<title>${words.title} | Demo Mağaza</title><meta property="og:locale" content="en_US"/>`,
      `</head><body><a href="#main">${words.skip}</a><nav><a href="/kategori/bicak">Bıçaklar</a></nav>`,
      `<main><h1>${words.heading}</h1></main></body></html>`,
    ].join("")
  const row = { path: "/en/cart", status: 200 }

  it("passes an English cart whose shop content alone is Turkish", () => {
    const english = cartPage({ title: "Your cart", heading: "Your cart", skip: "Skip to content" })
    const results = checkRow(row, [answer("bot", english)], BASE, null)
    expect(results.lang.verdict).toBe("ok")
    expect(results.shell.verdict).toBe("ok")
  })

  it("fails an English cart that still shows the Turkish shell", () => {
    const turkish = cartPage({ title: "Sepetim", heading: "Sepetim", skip: "İçeriğe geç" })
    const results = checkRow(row, [answer("bot", turkish)], BASE, null)
    expect(results.shell.verdict).toBe("FAIL")
    expect(results.shell.detail).toContain("Sepetim")
    expect(results.shell.detail).toContain("İçeriğe geç")
  })

  /** An `/en/urun/...` page: a Product's JSON-LD, its buttons in the words given. */
  const productPage = (buttons: string) =>
    [
      `<!DOCTYPE html><html lang="en"><head><title>Linen Shirt | Demo Mağaza</title>`,
      `<script type="application/ld+json">${PRODUCT_LD}</script></head><body>`,
      `<nav><a href="/kategori/bicak">Bıçaklar</a><a href="/indirim">İndirim</a></nav>`,
      `<main><h1>Linen Shirt</h1>${buttons}</main></body></html>`,
    ].join("")
  const productRow = { path: "/en/urun/linen-shirt", status: 200 }

  it("passes an English product page whose shop menu alone is Turkish", () => {
    const page = productPage("<button>Add to cart</button><p>In stock</p>")
    const results = checkRow(productRow, [answer("bot", page)], BASE, null)
    expect(results.shell.verdict).toBe("ok")
  })

  it("fails an English product page that shows the product page's Turkish words", () => {
    const page = productPage("<button>Sepete ekle</button><p>Stokta</p><p>Önceki fiyat: $12</p>")
    const results = checkRow(productRow, [answer("bot", page)], BASE, null)
    expect(results.shell.verdict).toBe("FAIL")
    expect(results.shell.detail).toContain("Sepete ekle")
    expect(results.shell.detail).toContain("Stokta")
    expect(results.shell.detail).toContain("Önceki fiyat:")
  })

  it("looks for a placeholder text's longer fragments only", () => {
    expect(shownParts("Sepete ekle")).toEqual(["Sepete ekle"])
    expect(shownParts("{price}'den başlayan")).toEqual(["'den başlayan"])
    // "indirim" alone could be the shop's own menu
    expect(shownParts("%{percent} indirim")).toEqual([])
    expect([shownParts("Yeni"), shownParts("Program")]).toEqual([[], []])
    expect(turkishTextsOf(PRODUCT_NAMESPACES)).not.toContain("Visa")
  })

  it("has nothing to check on a Turkish page", () => {
    const results = checkRow({ path: "/sepet", status: 200 }, [answer("bot", html())], BASE, null)
    expect(results.shell.verdict).toBe("-")
  })
})

describe("the smoke run's checks", () => {
  const row = { path: "/urun/keten", status: 200 }
  const good = html({ canonical: "https://magaza.example/urun/keten", jsonLd: [PRODUCT_LD] })

  it("pass a Turkish product page that answers every variant alike", () => {
    const { seo, ...results } = checkRow(
      row,
      [answer("bot", good), answer("al-en", good)],
      BASE,
      null
    )
    expect(seo?.htmlLang).toBe("tr")
    expect(Object.values(results).map(({ verdict }) => verdict)).not.toContain("FAIL")
    expect(results.price.detail).toBe("TRY 1250.00")
  })

  it("fail a redirect, an hreflang Link header, a language Vary and a body per language", () => {
    const results = checkRow(
      row,
      [
        answer("bot", good),
        answer("al-en", html({ price: "$12.00" }), {
          status: 307,
          location: "/en/urun/keten",
          link: '<https://magaza.example/en>; rel="alternate"; hreflang="en"',
          vary: "Accept-Language, Cookie",
        }),
      ],
      BASE,
      null
    )
    expect(results.status.verdict).toBe("FAIL")
    expect(results.redirect.detail).toContain("al-en: Location /en/urun/keten")
    expect(results.link.verdict).toBe("FAIL")
    expect(results.vary.detail).toBe("al-en: Vary accept-language,cookie")
    expect(results.digest.detail).toBe("body differs for al-en")
  })

  it("fail a canonical that is not the page's own, and dollars on a Turkish page", () => {
    const usd = JSON.stringify({ "@type": "Product", offers: { price: 12, priceCurrency: "USD" } })
    const body = html({ canonical: "https://magaza.example/kategori/x", jsonLd: [usd] })
    const results = checkRow(row, [answer("bot", body)], BASE, null)
    expect(results.canonical.detail).toBe("not self: https://magaza.example/kategori/x")
    expect(results.price.detail).toBe("priceCurrency USD on a tr page (expected TRY)")
  })

  it("fail a JSON-LD price the page does not show", () => {
    const body = html({ jsonLd: [PRODUCT_LD], price: "1.300,00 TL" })
    expect(checkRow(row, [answer("bot", body)], BASE, null).price.detail).toBe(
      "price 1250.00 not shown in the HTML"
    )
  })

  it("warn of a missing canonical and expect a 404 where the row says so", () => {
    const results = checkRow(row, [answer("bot", html())], BASE, null)
    expect(results.canonical.verdict).toBe("warn")
    const missing = checkRow(
      { path: "/en", status: 404 },
      [answer("bot", html(), { status: 404 })],
      BASE,
      null
    )
    expect(missing.status.verdict).toBe("ok")
    expect(missing.lang.verdict).toBe("-")
  })
})

describe("the smoke run's hreflang check", () => {
  const tr = "https://magaza.example/urun/keten"
  const en = "https://magaza.example/en/urun/linen"
  const pair: [string, string][] = [
    ["tr", tr],
    ["en", en],
    ["x-default", tr],
  ]

  it("passes a reciprocal, self-naming cluster", async () => {
    const own = pageSeoOf(html({ hreflang: pair }))
    const other = pageSeoOf(html({ lang: "en", hreflang: pair }))
    const result = await hreflangCheck("/urun/keten", own, BASE, () => Promise.resolve(other))
    expect(result).toEqual({ verdict: "ok", detail: "tr,en,x-default" })
  })

  it("fails a page the other language does not name back, and a bad code", async () => {
    const own = pageSeoOf(html({ hreflang: [...pair, ["english", en]] }))
    const other = pageSeoOf(html({ lang: "en", hreflang: [["en", en]] }))
    const result = await hreflangCheck("/urun/keten", own, BASE, () => Promise.resolve(other))
    expect(result.verdict).toBe("FAIL")
    expect(result.detail).toContain("invalid code english")
    expect(result.detail).toContain("/en/urun/linen does not name the same cluster back")
  })

  it("has nothing to check on a page with no hreflang", async () => {
    const result = await hreflangCheck("/", pageSeoOf(html()), BASE, () => Promise.resolve(null))
    expect(result.verdict).toBe("-")
  })
})

describe("the smoke run's SEO snapshot", () => {
  it("diffs two saves line by line", () => {
    const before = { "/": snapshotEntry(200, pageSeoOf(html({ jsonLd: [PRODUCT_LD] }))) }
    const after = { "/": snapshotEntry(200, pageSeoOf(html({ lang: "en" }))) }
    expect(diffSnapshots(before, before)).toEqual([])
    expect(diffSnapshots(before, after)).toEqual([
      '- /.htmlLang = "tr"',
      '+ /.htmlLang = "en"',
      "+ /.jsonLd = []",
      '- /.jsonLd[0].@type = "Product"',
      '- /.jsonLd[0].offers.@type = "Offer"',
      '- /.jsonLd[0].offers.price = "1250.00"',
      '- /.jsonLd[0].offers.priceCurrency = "TRY"',
    ])
  })
})
