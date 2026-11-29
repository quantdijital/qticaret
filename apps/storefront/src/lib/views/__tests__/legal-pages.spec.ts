import { describe, expect, it } from "vitest"
import { contractsOf } from "@/lib/checkout/place-order"
import { t, wordsIn } from "@/lib/i18n"
import { contractViewOf } from "../contract-view"
import { LEGAL_PAGES, LEGAL_SLUGS, legalAlternates, legalPageOf, legalPath } from "../legal-pages"

const ORIGIN = "https://ornek.com"

/** docs/24 E1: the legal texts' own English addresses beside the Turkish ones. */
describe("the legal pages' addresses", () => {
  it("keep every Turkish address as it was", () => {
    expect(legalPath("distance_sales")).toBe("/yasal/mesafeli-satis-sozlesmesi")
    expect(legalPath("privacy_notice", "tr")).toBe("/yasal/kvkk-aydinlatma-metni")
    for (const [slug, kind] of Object.entries(LEGAL_PAGES)) {
      expect(legalPageOf(slug, "tr")).toEqual({ kind })
    }
  })

  it("give each kind one English address of its own under /en/policies", () => {
    expect(legalPath("distance_sales", "en")).toBe("/en/policies/distance-sales-agreement")
    expect(legalPath("pre_information", "en")).toBe("/en/policies/preliminary-information-form")
    const kinds = Object.values(LEGAL_SLUGS.en)
    expect(new Set(kinds)).toEqual(new Set(Object.values(LEGAL_PAGES)))
    expect(kinds).toHaveLength(Object.keys(LEGAL_PAGES).length)
    expect(legalPageOf("distance-sales-agreement", "en")).toEqual({ kind: "distance_sales" })
  })

  it("send a Turkish slug under /en to the English address; an English slug is no Turkish page", () => {
    expect(legalPageOf("mesafeli-satis-sozlesmesi", "en")).toEqual({
      redirect: "/en/policies/distance-sales-agreement",
    })
    expect(legalPageOf("distance-sales-agreement", "tr")).toBeNull()
    expect(legalPageOf("yok", "en")).toBeNull()
    expect(legalPageOf("__proto__", "en")).toBeNull()
  })
})

describe("the legal pages' hreflang", () => {
  it("is none on a Turkish page without an English text: its canonical as before", () => {
    expect(legalAlternates(ORIGIN, "return_policy", "tr", [])).toEqual({
      canonical: `${ORIGIN}/yasal/iade-politikasi`,
    })
  })

  it("is reciprocal while both languages are served, x-default the Turkish page", () => {
    const languages = {
      tr: `${ORIGIN}/yasal/mesafeli-satis-sozlesmesi`,
      en: `${ORIGIN}/en/policies/distance-sales-agreement`,
      "x-default": `${ORIGIN}/yasal/mesafeli-satis-sozlesmesi`,
    }
    expect(legalAlternates(ORIGIN, "distance_sales", "tr", ["en"])).toEqual({
      canonical: languages.tr,
      languages,
    })
    expect(legalAlternates(ORIGIN, "distance_sales", "en", ["tr"])).toEqual({
      canonical: languages.en,
      languages,
    })
  })
})

describe("a contract at the payment step", () => {
  const contract = { kind: "distance_sales" as const, version: 2, title: "T", html: "<p>x</p>" }

  it("is the backend's Turkish text as it was, nothing added", () => {
    expect(contractViewOf(contract, t)).toEqual(contract)
  })

  it("in English names its language and links the Turkish text", () => {
    const view = contractViewOf(
      {
        ...contract,
        title: "Distance Sales Agreement",
        locale: "en",
        source: { locale: "tr", title: "Mesafeli Satış Sözleşmesi" },
      },
      wordsIn("en")
    )
    expect(view).toMatchObject({
      locale: "en",
      source: {
        label: "Turkish version: Mesafeli Satış Sözleşmesi",
        path: "/yasal/mesafeli-satis-sozlesmesi",
      },
    })
  })

  it("goes back with the consent in its language", () => {
    expect(
      contractsOf(["distance_sales:2", "pre_information:1:en", "pre_information:1:EN", "x:1"])
    ).toEqual([
      { kind: "distance_sales", version: 2 },
      { kind: "pre_information", version: 1, locale: "en" },
    ])
  })

  it("in English carries the hash of the text shown, back to the backend with the consent", () => {
    const hash = "0f".repeat(32)
    const view = contractViewOf({ ...contract, locale: "en", body_hash: hash }, wordsIn("en"))
    // Turkish: no hash added, as before
    const turkish = contractViewOf({ ...contract, body_hash: hash }, t)

    expect(view.body_hash).toBe(hash)
    expect(turkish).not.toHaveProperty("body_hash")
    expect(
      contractsOf([`distance_sales:2:en:${hash}`, "pre_information:1:en:nothex", "x:1"])
    ).toEqual([{ kind: "distance_sales", version: 2, locale: "en", body_hash: hash }])
  })
})
