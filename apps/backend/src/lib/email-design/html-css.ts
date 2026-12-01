/**
 * The inline CSS an HTML block may keep (docs/27, HTML bloğu): rebuilt
 * from an allow list, never filtered. Layout, colour, type and borders
 * only; a value of plain characters, its functions colours and `calc`.
 * Anything else (a backslash escape, an at-rule, a `url()`, `expression`,
 * an unknown property, a position that floats over the mail client's own
 * screen, one that hides words or slides them over others) leaves the
 * declaration out; what is kept is written again from
 * the parts read. No `<style>` sheet is kept at all (Gmail drops most of
 * one anyway, and a sheet reaches the whole message, not the block).
 */

const PROPERTIES = new Set([
  "color",
  "background-color",
  "background",
  "font",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-decoration",
  "text-transform",
  "vertical-align",
  "white-space",
  "word-break",
  "direction",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "border-color",
  "border-style",
  "border-width",
  "border-radius",
  "border-collapse",
  "border-spacing",
  "width",
  "min-width",
  "max-width",
  "height",
  "min-height",
  "max-height",
  "display",
  "table-layout",
  "list-style-type",
  "opacity",
  "overflow",
])

// One character class under one quantifier, anchored: linear, no backtracking.
// Words, numbers, units, colours, commas, quotes for a font's name, `!important`, `/`
const VALUE = /^[a-zA-Z0-9#.,%\s()'!/+*-]+$/
const FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "calc"])
// A `background` keeps a colour only: no image, no gradient
const BACKGROUND = /^[a-zA-Z0-9#.,%\s()]+$/

const isNameCharacter = (code: number) =>
  (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || code === 0x2d

/** The names of the functions a value calls (`rgb(` → "rgb"), read backwards from each `(`. */
function functionsOf(value: string): string[] {
  const names: string[] = []
  for (let open = value.indexOf("("); open >= 0; open = value.indexOf("(", open + 1)) {
    let start = open
    while (start > 0 && isNameCharacter(value.charCodeAt(start - 1))) {
      start--
    }
    names.push(value.slice(start, open).toLowerCase())
  }
  return names
}

function declaration(text: string): string | null {
  const colon = text.indexOf(":")
  if (colon < 0) {
    return null
  }
  const property = text.slice(0, colon).trim().toLowerCase()
  const value = text.slice(colon + 1).trim()
  if (!PROPERTIES.has(property) || value === "" || !VALUE.test(value)) {
    return null
  }
  if (property === "background" && !BACKGROUND.test(value)) {
    return null
  }
  if (functionsOf(value).some((name) => !FUNCTIONS.has(name))) {
    return null
  }
  if (hides(property, value.toLowerCase())) {
    return null
  }
  return `${property}:${value}`
}

// A length as written: `12px`, `.5em`, `0`; the first one in a value
const LENGTH = /(?:^|[\s/])(\d*\.?\d+)(px|pt|em|rem|%)?(?=$|[\s/])/

/** The smallest readable size per unit: 8px, 6pt, half an em. */
const MIN_FONT: Readonly<Record<string, number>> = { px: 8, pt: 6, em: 0.5, rem: 0.5, "%": 50 }

function tooSmallFont(value: string): boolean {
  const found = LENGTH.exec(value)
  if (!found) {
    return false
  }
  const size = Number(found[1])
  return size === 0 || (found[2] !== undefined && size < (MIN_FONT[found[2]] ?? 0))
}

/**
 * A declaration that hides words or moves them over others (the reader
 * sees what the shop did not mean to show, or misses what it must): a
 * negative margin, `display:none`, opacity under 0.2, a font under 8px.
 */
function hides(property: string, value: string): boolean {
  if (property.startsWith("margin")) {
    return value.includes("-")
  }
  switch (property) {
    case "display":
      return value.includes("none")
    case "opacity": {
      const amount = Number.parseFloat(value)
      return Number.isNaN(amount) || (value.includes("%") ? amount / 100 : amount) < 0.2
    }
    case "font-size":
    case "font":
      return tooSmallFont(value)
    default:
      return false
  }
}

const isZero = (value: string) => /^0*\.?0*(px|pt|em|rem|%)?$/.test(value.trim())

/** A zero height with its overflow hidden hides the box's words: both are left out. */
function withoutCollapse(kept: string[]): string[] {
  const valueOf = (name: string) =>
    kept.find((part) => part.startsWith(`${name}:`))?.slice(name.length + 1) ?? null
  const overflow = valueOf("overflow")?.toLowerCase() ?? ""
  if (!/hidden|clip/.test(overflow)) {
    return kept
  }
  const zero = ["height", "max-height"].filter((name) => {
    const value = valueOf(name)
    return value !== null && isZero(value)
  })
  if (zero.length === 0) {
    return kept
  }
  return kept.filter(
    (part) => !part.startsWith("overflow:") && !zero.some((name) => part.startsWith(`${name}:`))
  )
}

/**
 * A `style` attribute as kept: none at all when it holds an escape, an
 * at-rule, a double quote, a brace or an angle bracket; else each
 * declaration the list reads in full. Null when none is kept.
 */
export function cleanInlineStyle(text: string): string | null {
  if (/[\\@"<>{}]/.test(text)) {
    return null
  }
  const kept = withoutCollapse(
    text
      .split(";")
      .map((part) => part.trim())
      .filter((part) => part !== "")
      .map(declaration)
      .filter((part): part is string => part !== null)
  )
  return kept.length > 0 ? kept.join(";") : null
}
