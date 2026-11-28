import type { Result } from "./checks.ts"
import type { PageSeo } from "./html.ts"

// ISO 639-1 language, optionally an ISO 3166-1 region (K16); or x-default (K17)
const CODE = /^(?:x-default|[a-z]{2}(?:-[A-Za-z]{2})?)$/

const pathOf = (href: string, base: URL): string => {
  const url = new URL(href, base)
  return `${url.pathname}${url.search}`
}

/** A cluster as `lang path` lines, sorted: two pages' clusters compare as strings. */
const clusterOf = (seo: PageSeo, base: URL): string =>
  seo.hreflang
    .map(({ lang, href }) => `${lang} ${pathOf(href, base)}`)
    .sort()
    .join(" | ")

/**
 * K7, K16, K17: valid codes, one URL per code, at most one x-default, the
 * page names itself, and every page it names names it back with the same
 * cluster. `seoAt` fetches another page (as Googlebot) for the round trip.
 */
export async function hreflangCheck(
  path: string,
  seo: PageSeo | null,
  base: URL,
  seoAt: (path: string) => Promise<PageSeo | null>
): Promise<Result> {
  if (!seo || seo.hreflang.length === 0) {
    return seo ? { verdict: "-", detail: "none" } : { verdict: "-" }
  }
  const problems: string[] = []
  const codes = seo.hreflang.map(({ lang }) => lang)
  const invalid = codes.filter((code) => !CODE.test(code))
  if (invalid.length) {
    problems.push(`invalid code ${invalid.join(",")}`)
  }
  const repeated = codes.filter((code, index) => codes.indexOf(code) !== index)
  if (repeated.length) {
    problems.push(`repeated ${[...new Set(repeated)].join(",")}`)
  }
  const relative = seo.hreflang.filter(({ href }) => !/^https?:\/\//.test(href))
  if (relative.length) {
    problems.push(`not absolute: ${relative.map(({ href }) => href).join(", ")}`)
  }
  const own = pathOf(path, base)
  const targets = [
    ...new Set(
      seo.hreflang.filter(({ lang }) => lang !== "x-default").map(({ href }) => pathOf(href, base))
    ),
  ]
  if (!targets.includes(own)) {
    problems.push("does not name itself")
  }
  const cluster = clusterOf(seo, base)
  for (const target of targets.filter((each) => each !== own)) {
    const other = await seoAt(target)
    if (!other) {
      problems.push(`${target} is not a 200`)
    } else if (clusterOf(other, base) !== cluster) {
      problems.push(`${target} does not name the same cluster back`)
    }
  }
  return problems.length
    ? { verdict: "FAIL", detail: problems.join("; ") }
    : { verdict: "ok", detail: codes.join(",") }
}
