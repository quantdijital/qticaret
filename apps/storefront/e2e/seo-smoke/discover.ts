import { readFile } from "node:fs/promises"
import type { Row } from "./checks.ts"
import { decodeEntities } from "./html.ts"

export type Get = (path: string) => Promise<{ status: number; text: string }>

/** A rows file: `{ "rows": [...] }` or a bare array; a row is a path or `{ path, status }`. */
export async function rowsFrom(file: string): Promise<Row[]> {
  const parsed = JSON.parse(await readFile(file, "utf8")) as unknown
  const list = Array.isArray(parsed) ? parsed : (parsed as { rows?: unknown } | null)?.rows
  if (!Array.isArray(list)) {
    throw new Error(`${file}: expected { "rows": [...] } or an array`)
  }
  return list.map((entry: unknown) => {
    if (typeof entry === "string") {
      return { path: entry, status: 200 }
    }
    const row = entry as { path?: unknown; status?: unknown }
    if (typeof row.path !== "string" || !row.path.startsWith("/")) {
      throw new Error(`${file}: a row's path must start with "/": ${JSON.stringify(entry)}`)
    }
    return { path: row.path, status: typeof row.status === "number" ? row.status : 200 }
  })
}

const locsOf = (xml: string): string[] =>
  [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(([, loc]) => decodeEntities(loc ?? ""))

const pathOf = (url: string): string | null => {
  try {
    const parsed = new URL(url)
    return `${parsed.pathname}${parsed.search}`
  } catch {
    return null
  }
}

/** An English product sitemap's file (docs/24 B-5, K20): only once a product opened there (C8). */
const ENGLISH_PRODUCTS = /^\/sitemap-products-en-\d+\.xml$/

/** The first English product page the sitemap lists, if the shop has one (C8, K22). */
async function englishProduct(get: Get, sitemaps: readonly string[]): Promise<string | null> {
  const file = sitemaps
    .flatMap((loc) => pathOf(loc) ?? [])
    .find((path) => ENGLISH_PRODUCTS.test(path))
  const answer = file ? await get(file) : null
  const first = answer?.status === 200 ? locsOf(answer.text)[0] : undefined
  return first ? pathOf(first) : null
}

/** The sitemap's page paths (its index followed one level), else the home page's own links. */
async function candidatePaths(
  get: Get
): Promise<{ paths: string[]; from: string; english?: string | null }> {
  const index = await get("/sitemap.xml")
  if (index.status === 200) {
    let locs = locsOf(index.text)
    let english: string | null = null
    if (/<sitemapindex\b/.test(index.text)) {
      english = await englishProduct(get, locs)
      const children = await Promise.all(
        locs.slice(0, 8).flatMap((loc) => {
          const path = pathOf(loc)
          return path ? [get(path)] : []
        })
      )
      locs = children.flatMap((child) => (child.status === 200 ? locsOf(child.text) : []))
    }
    const paths = locs.flatMap((loc) => pathOf(loc) ?? [])
    if (paths.length) {
      return { paths, from: "sitemap", english }
    }
  }
  const home = await get("/")
  const links = [...home.text.matchAll(/href="(\/[^"#]*)"/g)].map(([, href]) =>
    decodeEntities(href ?? "")
  )
  return { paths: [...new Set(links)], from: "home page links (no sitemap)" }
}

/**
 * A product, a blog post, a category and, when it has one, the category's
 * second page (docs/24 §3: the sample pages every phase compares).
 */
export async function discoveredRows(get: Get): Promise<{ rows: Row[]; from: string }> {
  const { paths, from, english } = await candidatePaths(get)
  const rows: Row[] = []
  const product = paths.find((path) => /^\/urun\/[^/?]+$/.test(path))
  const post = paths.find(
    (path) => /^\/blog\/[^/?]+$/.test(path) && !/^\/blog\/(kategori|etiket|yazar)$/.test(path)
  )
  if (product) {
    rows.push({ path: product, status: 200 })
  }
  const categories = paths.filter((path) => /^\/kategori\/[^?]+$/.test(path)).slice(0, 6)
  let category: { path: string; second: string | null } | null = null
  for (const path of categories) {
    const page = await get(path)
    const second = `${path}?sayfa=2`
    if (page.status === 200 && page.text.includes(`href="${second}"`)) {
      category = { path, second }
      break
    }
  }
  const first = category ?? (categories[0] ? { path: categories[0], second: null } : null)
  if (first) {
    rows.push({ path: first.path, status: 200 })
    if (first.second) {
      rows.push({ path: first.second, status: 200 })
    }
  }
  if (post) {
    rows.push({ path: post, status: 200 })
  }
  // An English-complete product (C8): 200, indexed, its hreflang pair checked against the
  // Turkish rows, and no Turkish product page words in its body (the shell check, K22)
  if (english) {
    rows.push({ path: english, status: 200 })
  }
  return { rows, from }
}
