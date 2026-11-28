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

/** The sitemap's page paths (its index followed one level), else the home page's own links. */
async function candidatePaths(get: Get): Promise<{ paths: string[]; from: string }> {
  const index = await get("/sitemap.xml")
  if (index.status === 200) {
    let locs = locsOf(index.text)
    if (/<sitemapindex\b/.test(index.text)) {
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
      return { paths, from: "sitemap" }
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
  const { paths, from } = await candidatePaths(get)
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
  return { rows, from }
}
