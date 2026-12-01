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
 * every picture but https or an inline raster (`data:image/png|jpeg|gif|webp`);
 * inline CSS rebuilt from its own allow list (`html-css.ts`). Run at save
 * (what is stored is already clean) and again where it is drawn, where
 * each link also goes through the campaign's `link` (absolute, utm),
 * then through the click redirect with every other link at send time.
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

function keepAttribute(name: string, value: string): string | null {
  const trimmed = value.trim()
  if (name.startsWith("on")) {
    return null
  }
  switch (name) {
    case "href":
      return isEmailHref(trimmed) ? trimmed : null
    case "src":
      return isEmailImage(trimmed) || INLINE_RASTER.test(trimmed) ? trimmed : null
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

export interface CleanHtml {
  html: string
  /** Its words, for the plain-text twin. */
  text: string
}

/**
 * The block's HTML as it may be stored or drawn. `link` gives each link
 * as the message carries it; null drops the link and keeps its words.
 */
export function cleanEmailHtml(
  code: string,
  link: (href: string) => string | null = (href) => href
): CleanHtml {
  // RETURN_DOM: the cleaned `<body>`, an element of jsdom's window
  const body = purifier().sanitize(code, CONFIG) as unknown as HTMLElement
  for (const anchor of Array.from(body.querySelectorAll("a"))) {
    const href = anchor.getAttribute("href")
    const to = href === null ? null : link(href)
    if (to === null) {
      anchor.removeAttribute("href")
    } else {
      anchor.setAttribute("href", to)
    }
  }
  const text = body.textContent.replace(/\s+/g, " ").trim()
  return { html: body.innerHTML.trim(), text }
}
