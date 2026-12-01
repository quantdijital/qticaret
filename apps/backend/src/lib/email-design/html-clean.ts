import { randomBytes } from "node:crypto"
import createDOMPurify from "dompurify"
import type { Config, UponSanitizeAttributeHookEvent } from "dompurify"
// jsdom 26, as the SVG cleaner (`media/svg-clean.ts`): it parses only, no script ever runs in it
import { JSDOM } from "jsdom"
import { cleanInlineStyle } from "./html-css"
import { isEmailHref, isEmailImage } from "./hrefs"

/**
 * The HTML block's cleaner (docs/27, HTML bloğu): DOMPurify over jsdom,
 * held to an allow list of the tags and attributes an e-mail's layout
 * needs (tables, text, pictures, links). Gone, with everything inside
 * them where they hold content: scripts, style sheets, frames, objects,
 * embeds, forms and their fields, `meta`, `base`, `link`, SVG and MathML;
 * every `on*` handler; every link but https and the shop's own paths;
 * every picture but https or an inline raster (`data:image/png|jpeg|gif|webp`),
 * and a save takes an https one only from the shop's media library
 * (`workflows/email-design/records.ts`, adr/0050 §4: no outside pixel);
 * every address rewritten as the URL parser writes it; inline CSS rebuilt
 * from its own allow list (`html-css.ts`). Run at save (what is stored is
 * already clean) and again where it is drawn, where each link also goes
 * through the campaign's `link` (absolute, utm), then, where the shop
 * measures its e-mails (docs/27 M5, `email-metrics/rewrite.ts`), through
 * the signed click redirect with every other link of the message.
 *
 * Loaded only when a block needs it (`html.ts`): jsdom stays out of a
 * process that draws no HTML block.
 */

const TAGS = [
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "caption",
  "center",
  "code",
  "col",
  "colgroup",
  "div",
  "em",
  "font",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "small",
  "span",
  "strike",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
]

const ATTRIBUTES = [
  "href",
  "title",
  "target",
  "src",
  "alt",
  "width",
  "height",
  "style",
  "align",
  "valign",
  "bgcolor",
  "border",
  "cellpadding",
  "cellspacing",
  "colspan",
  "rowspan",
  "color",
  "face",
  "size",
  "dir",
  "lang",
  "role",
]

const INLINE_RASTER = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i
// Plain attribute values: no markup, no script scheme, no escape
const PLAIN = /^[^<>\\]*$/

const CONFIG: Config & { RETURN_DOM: true } = {
  ALLOWED_TAGS: TAGS,
  ALLOWED_ATTR: ATTRIBUTES,
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOW_UNKNOWN_PROTOCOLS: false,
  ADD_DATA_URI_TAGS: ["img"],
  // Gone with what they hold, beside DOMPurify's own list (script, style, …)
  ADD_FORBID_CONTENTS: ["form", "select", "textarea", "button", "object", "iframe", "noscript"],
  RETURN_DOM: true,
}

/**
 * An address as the WHATWG parser writes it: `<`, `>`, `"`, spaces and
 * the like percent-encoded, so no link can close the markup around it
 * (`</mj-text>`) once it is drawn. A shop path keeps its path only.
 */
function normalAddress(value: string, takes: (value: string) => boolean): string | null {
  if (!takes(value)) {
    return null
  }
  try {
    const url = value.startsWith("/") ? new URL(value, "https://shop.invalid") : new URL(value)
    const written = value.startsWith("/")
      ? url.origin === "https://shop.invalid"
        ? `${url.pathname}${url.search}${url.hash}`
        : null
      : url.href
    return written !== null && takes(written) ? written : null
  } catch {
    return null
  }
}

function keepAttribute(name: string, value: string): string | null {
  const trimmed = value.trim()
  if (name.startsWith("on")) {
    return null
  }
  switch (name) {
    case "href":
      return normalAddress(trimmed, isEmailHref)
    case "src":
      return INLINE_RASTER.test(trimmed) ? trimmed : normalAddress(trimmed, isEmailImage)
    case "style":
      return cleanInlineStyle(value)
    case "target":
      return "_blank"
    default:
      return PLAIN.test(value) && !/javascript:|data:|vbscript:/i.test(value) ? value : null
  }
}

let purify: ReturnType<typeof createDOMPurify> | undefined

function purifier(): ReturnType<typeof createDOMPurify> {
  if (!purify) {
    const made = createDOMPurify(new JSDOM("").window)
    made.addHook("uponSanitizeAttribute", (_node, data: UponSanitizeAttributeHookEvent) => {
      const kept = keepAttribute(data.attrName.toLowerCase(), data.attrValue)
      data.keepAttr = kept !== null
      data.attrValue = kept ?? ""
    })
    purify = made
  }
  return purify
}

/**
 * The cleaned block, its links left open: `parts` is the HTML cut where
 * each link's ` href="…"` goes (one more part than `hrefs`), so a message
 * fills its own links (`html.ts`) without parsing the code again.
 */
export interface CleanTemplate {
  parts: string[]
  hrefs: string[]
  /** Every picture's address kept (https or an inline raster), for the save's media check. */
  images: string[]
  /** Its words, for the plain-text twin. */
  text: string
}

export function cleanEmailHtml(code: string): CleanTemplate {
  // RETURN_DOM: the cleaned `<body>`, an element of jsdom's window
  const body = purifier().sanitize(code, CONFIG) as unknown as HTMLElement
  // A mark no code can hold: drawn in place of each link, then cut on
  const mark = `qthref${randomBytes(12).toString("hex")}n`
  const hrefs: string[] = []
  for (const anchor of Array.from(body.querySelectorAll("a"))) {
    const href = anchor.getAttribute("href")
    if (href !== null) {
      anchor.setAttribute("href", `${mark}${String(hrefs.length)}`)
      hrefs.push(href)
    }
  }
  const images = Array.from(body.querySelectorAll("img")).flatMap((image) => {
    const src = image.getAttribute("src")
    return src === null ? [] : [src]
  })
  const text = body.textContent.replace(/\s+/g, " ").trim()
  // Cut at each link, in document order: `hrefs[i]` goes between parts i and i+1
  const pieces = body.innerHTML.trim().split(new RegExp(` href="${mark}\\d+"`))
  return { parts: pieces, hrefs, images, text }
}
