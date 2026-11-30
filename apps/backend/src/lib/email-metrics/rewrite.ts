import { escapeXml } from "../clients/xml"
import { linkable } from "./token"

/**
 * A marketing e-mail's HTML made measurable (docs/27 M5): every http(s)
 * link but the way out goes through the click redirect, and a 1×1 pixel
 * goes before `</body>`. The text part stays as it is (its clicks are not
 * counted), and so does any link too long or not absolute.
 */

export interface Measuring {
  /** The pixel's address. */
  open: string
  /** A link's address through the redirect. */
  click: (url: string) => string
  /** Links never rewritten: the recipient's way out (body and header). */
  keep: readonly (string | null | undefined)[]
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
}

/** A numeric reference's character; the reference as it is when it names none. */
function codePointOf(entity: string, digits: string, radix: number): string {
  const code = Number.parseInt(digits, radix)
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
    ? String.fromCodePoint(code)
    : entity
}

/**
 * An attribute's value as the mail client reads it: XML's named entities
 * and every numeric reference (`&#47;`, `&#x2F;`) undone, so the address
 * compared and signed is the one the client follows.
 */
export const unescapeAttribute = (value: string): string =>
  value.replace(
    /&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi,
    (entity, name?: string, decimal?: string, hex?: string) => {
      if (name !== undefined) {
        return ENTITIES[name.toLowerCase()] ?? entity
      }
      return decimal !== undefined
        ? codePointOf(entity, decimal, 10)
        : codePointOf(entity, hex ?? "", 16)
    }
  )

// An href in double or single quotes; MJML and our layout write double.
// Any value: whether it is an http(s) link is judged once unescaped
const HREF = /(\shref=)(["'])([^"']*)\2/gi

const pixelOf = (src: string) =>
  `<img src="${escapeXml(src)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;margin:0;padding:0;" />`

export function measureHtml(html: string, measuring: Measuring): string {
  const keep = new Set(measuring.keep.filter((url): url is string => typeof url === "string"))
  const linked = html.replace(HREF, (whole, prefix: string, quote: string, raw: string) => {
    const url = unescapeAttribute(raw)
    if (keep.has(url) || !linkable(url)) {
      return whole
    }
    return `${prefix}${quote}${escapeXml(measuring.click(url))}${quote}`
  })
  const pixel = pixelOf(measuring.open)
  const end = lastBodyEnd(linked)
  return end === -1 ? `${linked}${pixel}` : `${linked.slice(0, end)}${pixel}${linked.slice(end)}`
}

/**
 * Where the last `</body>` starts, in any letter case. Searched in the HTML
 * itself, never in a lower-cased copy: lower-casing "İ" gives two code
 * units, and every index after one would land a character early.
 */
function lastBodyEnd(html: string): number {
  let end = -1
  for (const match of html.matchAll(/<\/body\s*>/gi)) {
    end = match.index
  }
  return end
}
