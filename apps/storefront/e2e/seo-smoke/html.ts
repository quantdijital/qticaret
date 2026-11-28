import { createHash } from "node:crypto"

/**
 * What a crawler reads from a page's first HTML (docs/24 §9.1): the head's
 * SEO tags and the JSON-LD, plus a digest of the page that ignores what
 * differs on every request. Pure string work, no DOM: the smoke run needs
 * no dependency.
 */

export interface Hreflang {
  lang: string
  href: string
}

export interface PageSeo {
  htmlLang: string | null
  title: string | null
  description: string | null
  robots: string[]
  canonicals: string[]
  ogLocale: string | null
  contentLanguage: string | null
  hreflang: Hreflang[]
  /** Each block parsed, or the parse error's message. */
  jsonLd: ({ ok: true; value: unknown } | { ok: false; error: string })[]
  productPrice: { amount: string | null; currency: string | null }
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: String.fromCharCode(0xa0),
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) {
      return String.fromCodePoint(Number.parseInt(name.slice(2), 16))
    }
    if (name.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(name.slice(1), 10))
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

/** A tag's attributes, names lower case, values decoded. */
export function attributesOf(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  for (const match of tag.matchAll(/([^\s=/<>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    const name = match[1]?.toLowerCase() ?? ""
    attributes[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "")
  }
  return attributes
}

const JSON_LD = /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi

/** The head only: a body's own `<meta>` or `<link>` (a theme's) is no SEO tag. */
const headOf = (html: string): string => {
  const end = html.search(/<\/head>/i)
  return end === -1 ? html : html.slice(0, end)
}

export function pageSeoOf(html: string): PageSeo {
  const head = headOf(html)
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => attributesOf(tag))
  const links = [...head.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => attributesOf(tag))
  const meta = (key: "name" | "property" | "http-equiv", value: string) =>
    metas.filter((each) => each[key]?.toLowerCase() === value).map((each) => each["content"] ?? "")
  const rel = (value: string) =>
    links.filter((each) => (each["rel"] ?? "").toLowerCase().split(/\s+/).includes(value))
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1]
  const htmlTag = /<html\b[^>]*>/i.exec(html)?.[0]
  return {
    htmlLang: htmlTag ? (attributesOf(htmlTag)["lang"] ?? null) : null,
    title: title === undefined ? null : decodeEntities(title),
    description: meta("name", "description")[0] ?? null,
    robots: meta("name", "robots"),
    canonicals: rel("canonical").map((each) => each["href"] ?? ""),
    ogLocale: meta("property", "og:locale")[0] ?? null,
    contentLanguage: meta("http-equiv", "content-language")[0] ?? null,
    hreflang: rel("alternate")
      .filter((each) => each["hreflang"])
      .map((each) => ({ lang: each["hreflang"] ?? "", href: each["href"] ?? "" })),
    jsonLd: [...html.matchAll(JSON_LD)].map(([, raw]) => {
      try {
        return { ok: true as const, value: JSON.parse(raw ?? "") as unknown }
      } catch (error) {
        return { ok: false as const, error: error instanceof Error ? error.message : "bad JSON" }
      }
    }),
    productPrice: {
      amount: meta("property", "product:price:amount")[0] ?? null,
      currency: meta("property", "product:price:currency")[0] ?? null,
    },
  }
}

/**
 * The page as every visitor gets it: the scripts left out (React's flight
 * data numbers its chunks per render, `__next_r` is a per-request id) but
 * the JSON-LD, and the CSP nonce dropped. Text, links and head stay in.
 */
export function stableHtml(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (script) =>
      /type="application\/ld\+json"/i.test(script) ? script : ""
    )
    .replace(/\snonce="[^"]*"/gi, "")
}

export const digestOf = (html: string): string =>
  createHash("sha256").update(stableHtml(html)).digest("hex").slice(0, 16)

/** What a reader sees: tags and scripts gone, entities decoded, spaces folded. */
export function visibleText(html: string): string {
  const body = html.slice(Math.max(0, html.search(/<body\b/i)))
  return decodeEntities(
    body.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
  )
    .replace(/[\s\u00a0\u202f]+/g, " ")
    .trim()
}

/** Every `priceCurrency` and price-like amount in a JSON-LD block, however deep. */
export function offersOf(value: unknown): { currencies: string[]; amounts: string[] } {
  const currencies: string[] = []
  const amounts: string[] = []
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    if (node === null || typeof node !== "object") {
      return
    }
    for (const [key, inner] of Object.entries(node)) {
      if (key === "priceCurrency" && typeof inner === "string") {
        currencies.push(inner)
      } else if (
        (key === "price" || key === "lowPrice") &&
        (typeof inner === "string" || typeof inner === "number")
      ) {
        amounts.push(String(inner))
      } else {
        walk(inner)
      }
    }
  }
  walk(value)
  return { currencies, amounts }
}

/** The `@type`s of a block, a graph's included. */
export function typesOf(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(typesOf)
  }
  if (value === null || typeof value !== "object") {
    return []
  }
  const record = value as Record<string, unknown>
  const own = record["@type"]
  const types = Array.isArray(own) ? own.map(String) : typeof own === "string" ? [own] : []
  return [...types, ...typesOf(record["@graph"])]
}
