import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import type { Metadata } from "next"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { JsonLd as Block } from "@qticaret/types"
import { LOCALE_FORMATS } from "@qticaret/ui/lib/locale"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import { JsonLd } from "../JsonLd"
import { metadataOf } from "../metadata"
import { HOME_SEO, RESOLVED } from "./fixtures/tr-seo-pages"

const page = vi.hoisted(() => ({ headers: new Headers(), resolvePath: vi.fn() }))
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(page.headers) }))
vi.mock("@/lib/store-api/requests", () => ({ resolvePath: page.resolvePath }))

const { generateMetadata } = await import("../../../app/[...path]/page")

/** The Turkish pages every phase compares before and after (docs/24 §3, K23). */
const SAMPLE_PATHS = [
  "/",
  "/urun/keten-gomlek",
  "/kategori/gomlekler",
  "/kategori/gomlekler?sayfa=2",
  "/blog/keten-bakimi",
  "/blog/kategori/rehber?sayfa=2",
] as const

const LAYOUT = fileURLToPath(new URL("../../../app/layout.tsx", import.meta.url))

/**
 * The root layout's `<html lang>` on a Turkish address: every page's, the
 * 404's included. Since docs/24 B-3 the layout writes the request's
 * language (`lang={lang}`, the language list's tag); an unprefixed address
 * is the default language's.
 */
const htmlLang = () => {
  const source = readFileSync(LAYOUT, "utf8")
  const literal = /<html lang="([^"]+)"/.exec(source)?.[1]
  if (literal) {
    return literal
  }
  return source.includes("<html lang={lang}>") && source.includes("LOCALE_FORMATS[locale].lang")
    ? LOCALE_FORMATS[ROUTE_DEFAULT_LOCALE].lang
    : "(none)"
}

const textOf = (value: unknown): string => {
  if (value === null || value === undefined) {
    return "(none)"
  }
  if (typeof value === "string") {
    return value
  }
  if (typeof value === "object" && "absolute" in value) {
    return textOf(value.absolute)
  }
  return JSON.stringify(value)
}

/** Every `priceCurrency` in a block, however deep (offers, aggregate offers). */
function currenciesOf(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(currenciesOf)
  }
  if (value === null || typeof value !== "object") {
    return []
  }
  return Object.entries(value).flatMap(([key, inner]) =>
    key === "priceCurrency" && typeof inner === "string" ? [inner] : currenciesOf(inner)
  )
}

/** The JSON-LD as the page prints it, read back from the HTML. */
function jsonLdLines(blocks: readonly Block[]): string[] {
  const html = renderToStaticMarkup(createElement(JsonLd, { blocks }))
  const scripts = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)]
  return scripts.map(([, raw]) => {
    const block = JSON.parse(raw ?? "null") as Record<string, unknown>
    const currencies = [...new Set(currenciesOf(block))]
    return `${textOf(block["@type"])}${currencies.length ? ` priceCurrency=${currencies.join(",")}` : ""}`
  })
}

function sectionOf(path: string, metadata: Metadata, blocks: readonly Block[]): string {
  const og = (metadata.openGraph ?? {}) as Record<string, unknown>
  const languages = Object.keys(metadata.alternates?.languages ?? {})
  return [
    `## ${path}`,
    `html lang: ${htmlLang()}`,
    `title: ${textOf(metadata.title)}`,
    `description: ${textOf(metadata.description)}`,
    `canonical: ${textOf(metadata.alternates?.canonical)}`,
    `robots: ${textOf(metadata.robots)}`,
    `og:locale: ${textOf(og["locale"])}`,
    `og:type: ${textOf(og["type"])}`,
    `og:url: ${textOf(og["url"])}`,
    `hreflang: ${languages.length ? languages.join(", ") : "(none)"}`,
    ...jsonLdLines(blocks).map((line) => `json-ld: ${line}`),
    "",
  ].join("\n")
}

beforeEach(() => {
  vi.clearAllMocks()
  page.resolvePath.mockImplementation((address: string) =>
    Promise.resolve(RESOLVED[address] ?? { type: "not_found", path: null })
  )
})

/**
 * The Turkish SEO output of the sample pages (docs/24 K23): canonical,
 * title, description, robots, `<html lang>`, og:locale, hreflang (none
 * while the shop is Turkish only) and JSON-LD with its currency. Any change
 * shows as a diff of `__snapshots__/tr-seo.txt` in review; the only one a
 * phase may bring is hreflang once the English storefront is on. Update
 * on purpose with `vitest run -u` and say why in the PR.
 */
describe("the Turkish SEO snapshot", () => {
  it("is what the sample pages print", async () => {
    const sections: string[] = []
    for (const path of SAMPLE_PATHS) {
      if (path === "/") {
        sections.push(sectionOf(path, metadataOf(HOME_SEO), HOME_SEO.jsonLd))
        continue
      }
      page.headers = new Headers({ "x-qt-url": path })
      const segments = path.split("?")[0]?.split("/").filter(Boolean) ?? []
      const metadata = await generateMetadata({ params: Promise.resolve({ path: segments }) })
      const resolved = RESOLVED[path]
      const blocks = resolved?.type === "entity" ? (resolved.seo?.jsonLd ?? []) : []
      sections.push(sectionOf(path, metadata, blocks))
    }
    await expect(sections.join("\n")).toMatchFileSnapshot("./__snapshots__/tr-seo.txt")
  })

  it("prices every offer in Turkish lira and writes no hreflang yet", () => {
    for (const resolved of Object.values(RESOLVED)) {
      const seo = resolved.type === "entity" ? resolved.seo : null
      for (const currency of currenciesOf(seo?.jsonLd ?? [])) {
        expect(currency).toBe("TRY")
      }
      expect(metadataOf(seo ?? HOME_SEO).alternates?.languages).toBeUndefined()
    }
  })
})
