import { registerProcessCache } from "../cache/process-caches"
import type * as Cleaner from "./html-clean"
import type { CleanTemplate } from "./html-clean"

/**
 * The HTML block's cleaner, loaded the first time a block needs it: jsdom
 * and DOMPurify stay out of every process that saves or draws no HTML
 * block. The text is held to its size and depth before it is parsed.
 */

/** The largest HTML block taken (UTF-8 bytes); Gmail cuts the whole e-mail at ~102 KB. */
export const EMAIL_HTML_MAX_BYTES = 20 * 1024

export const EMAIL_HTML_LIMITS = {
  /** HTML blocks in one e-mail (each language counted on its own). */
  blocks: 2,
  /** All of one e-mail's HTML blocks together (UTF-8 bytes). */
  totalBytes: 40 * 1024,
  /** Elements open inside one another, counted before the parser sees them. */
  depth: 64,
} as const

export interface CleanHtml {
  html: string
  /** Its words, for the plain-text twin. */
  text: string
}

// Void elements never hold another; every other start tag opens one level
const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "wbr"])
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)[^>]*>/g

/**
 * How deep the code nests, read from its tags alone (no parser): an
 * unclosed `<p>` counts as open, so this is never below what jsdom builds.
 */
export function htmlDepth(code: string): number {
  let depth = 0
  let deepest = 0
  for (const [whole, closing, name] of code.matchAll(TAG)) {
    if (closing) {
      depth = Math.max(0, depth - 1)
    } else if (!VOID.has((name ?? "").toLowerCase()) && !whole.endsWith("/>")) {
      depth++
      deepest = Math.max(deepest, depth)
    }
  }
  return deepest
}

/** Whether a block's code may be parsed at all: within its size and depth. */
export const htmlFits = (code: string): boolean =>
  Buffer.byteLength(code, "utf8") <= EMAIL_HTML_MAX_BYTES &&
  htmlDepth(code) <= EMAIL_HTML_LIMITS.depth

let cleaner: typeof Cleaner | undefined

// The last templates made, by the code they came from and by the HTML they
// gave: a save's preview draws its stored code without parsing it again
const CACHE_SIZE = 32
const templates = new Map<string, CleanTemplate>()
registerProcessCache(() => {
  templates.clear()
})

const EMPTY: CleanTemplate = { parts: [""], hrefs: [], images: [], text: "" }

function templateOf(code: string): CleanTemplate {
  const known = templates.get(code)
  if (known) {
    return known
  }
  if (!htmlFits(code)) {
    return EMPTY
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on first use only
  cleaner ??= require("./html-clean") as typeof Cleaner
  const made = cleaner.cleanEmailHtml(code)
  for (const key of [code, assemble(made, (href) => href)]) {
    templates.delete(key)
    templates.set(key, made)
  }
  while (templates.size > CACHE_SIZE) {
    const oldest = templates.keys().next().value
    if (oldest === undefined) {
      break
    }
    templates.delete(oldest)
  }
  return made
}

const attribute = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

function assemble(template: CleanTemplate, link: (href: string) => string | null): string {
  let html = template.parts[0] ?? ""
  template.hrefs.forEach((href, index) => {
    const to = link(href)
    html += `${to === null ? "" : ` href="${attribute(to)}"`}${template.parts[index + 1] ?? ""}`
  })
  return html
}

/**
 * The block's HTML as it may be stored or drawn. `link` gives each link
 * as the message carries it; null drops the link and keeps its words.
 * Nothing is drawn past the size or depth limit.
 */
export function sanitizeEmailHtml(
  code: string,
  link: (href: string) => string | null = (href) => href
): CleanHtml {
  const template = templateOf(code)
  return { html: assemble(template, link), text: template.text }
}

/** The pictures a block's code keeps, as cleaned (https or an inline raster). */
export const emailHtmlImages = (code: string): readonly string[] => templateOf(code).images
