import type { HreflangLink } from "./hreflang"

/**
 * Sitemap files (docs/13 §6): a `urlset` per kind of page, split at 50,000
 * URLs or 45 MB (under Google's 50 MB), product images in the image
 * extension, and an index naming every file. Pure: the caller lists the
 * pages. `priority` and `changefreq` are left out (Google ignores them).
 */

export interface SitemapEntry {
  /** Absolute. */
  loc: string
  lastmod: Date | null
  /** Absolute; at most 1,000 per URL. */
  images?: string[]
  /** The page's language versions (`hreflangSet`, docs/24 K8): none on a one-language shop. */
  alternates?: readonly HreflangLink[]
}

export interface SitemapFile {
  name: string
  content: string
  urls: number
}

/**
 * Google's limits, under its 50 MB; a file with language versions splits
 * at 10,000 URLs, since each URL carries a link per language (docs/24 K20).
 */
export const SITEMAP_LIMITS = {
  urls: 50_000,
  alternateUrls: 10_000,
  bytes: 45 * 1024 * 1024,
  images: 1_000,
} as const

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n'
const URLSET_OPEN =
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n'
// The xhtml namespace only where a file names language versions: a one-language shop's files stay as they were
const URLSET_OPEN_ALTERNATES =
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
const URLSET_CLOSE = "</urlset>\n"

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
}

export const escapeXml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char)

// W3C datetime, day precision is enough and stable across regenerations
const day = (date: Date): string => date.toISOString().slice(0, 10)

function urlXml(entry: SitemapEntry): string {
  const images = (entry.images ?? [])
    .slice(0, SITEMAP_LIMITS.images)
    .map((image) => `<image:image><image:loc>${escapeXml(image)}</image:loc></image:image>`)
    .join("")
  const lastmod = entry.lastmod ? `<lastmod>${day(entry.lastmod)}</lastmod>` : ""
  const alternates = (entry.alternates ?? [])
    .map(
      (link) =>
        `<xhtml:link rel="alternate" hreflang="${escapeXml(link.locale)}" href="${escapeXml(link.url)}"/>`
    )
    .join("")
  return `<url><loc>${escapeXml(entry.loc)}</loc>${lastmod}${alternates}${images}</url>\n`
}

/**
 * One kind of page as numbered files (`sitemap-products-1.xml`), none when
 * it has no pages; another language's under its code (`sitemap-products-en-1.xml`).
 */
export function urlsetFiles(kind: string, entries: readonly SitemapEntry[]): SitemapFile[] {
  const withAlternates = entries.some((entry) => (entry.alternates?.length ?? 0) > 0)
  const open = withAlternates ? URLSET_OPEN_ALTERNATES : URLSET_OPEN
  const maxUrls = withAlternates ? SITEMAP_LIMITS.alternateUrls : SITEMAP_LIMITS.urls
  const files: SitemapFile[] = []
  let body: string[] = []
  let bytes = 0
  const close = () => {
    if (body.length > 0) {
      files.push({
        name: `sitemap-${kind}-${String(files.length + 1)}.xml`,
        content: XML_HEAD + open + body.join("") + URLSET_CLOSE,
        urls: body.length,
      })
    }
    body = []
    bytes = 0
  }
  const frame = Buffer.byteLength(XML_HEAD + open + URLSET_CLOSE)
  for (const entry of entries) {
    const xml = urlXml(entry)
    const size = Buffer.byteLength(xml)
    if (body.length >= maxUrls || frame + bytes + size > SITEMAP_LIMITS.bytes) {
      close()
    }
    body.push(xml)
    bytes += size
  }
  close()
  return files
}

/** The index the storefront serves at `/sitemap.xml`, naming each file by its public address. */
export function sitemapIndex(
  files: readonly { name: string; lastmod: Date }[],
  origin: string
): string {
  const items = files
    .map(
      (file) =>
        `<sitemap><loc>${escapeXml(`${origin}/${file.name}`)}</loc><lastmod>${day(file.lastmod)}</lastmod></sitemap>\n`
    )
    .join("")
  return `${XML_HEAD}<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}</sitemapindex>\n`
}
