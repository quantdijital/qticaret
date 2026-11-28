import type { PageSeo } from "./html.ts"

/**
 * The SEO a path prints, normalized for `--save` and `--compare` (docs/24
 * K23): the head's SEO tags and the JSON-LD as parsed, nothing of the page
 * that changes per request. Saved before a phase, compared after it.
 */
export type SeoSnapshot = Record<string, Record<string, unknown>>

export function snapshotEntry(status: number, seo: PageSeo | null): Record<string, unknown> {
  if (!seo) {
    return { status }
  }
  return {
    status,
    htmlLang: seo.htmlLang,
    title: seo.title,
    description: seo.description,
    robots: seo.robots,
    canonical: seo.canonicals,
    ogLocale: seo.ogLocale,
    contentLanguage: seo.contentLanguage,
    hreflang: [...seo.hreflang].sort((a, b) => a.lang.localeCompare(b.lang)),
    productPrice: seo.productPrice,
    jsonLd: seo.jsonLd.map((block) => (block.ok ? block.value : { error: block.error })),
  }
}

/** `key.path = value` lines: a nested difference reads as one line. */
function flatten(value: unknown, prefix: string, into: Map<string, string>): Map<string, string> {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      into.set(prefix, "[]")
    }
    value.forEach((item, index) => flatten(item, `${prefix}[${String(index)}]`, into))
  } else if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
    if (entries.length === 0) {
      into.set(prefix, "{}")
    }
    for (const [key, inner] of entries) {
      flatten(inner, prefix ? `${prefix}.${key}` : key, into)
    }
  } else {
    into.set(prefix, JSON.stringify(value))
  }
  return into
}

/** The lines that differ: `-` the saved one, `+` today's. Empty when the two are the same. */
export function diffSnapshots(saved: SeoSnapshot, now: SeoSnapshot): string[] {
  const before = flatten(saved, "", new Map())
  const after = flatten(now, "", new Map())
  const keys = [...new Set([...before.keys(), ...after.keys()])].sort()
  return keys.flatMap((key) => {
    const old = before.get(key)
    const current = after.get(key)
    if (old === current) {
      return []
    }
    return [
      ...(old === undefined ? [] : [`- ${key} = ${old}`]),
      ...(current === undefined ? [] : [`+ ${key} = ${current}`]),
    ]
  })
}
