/**
 * The inline CSS an HTML block may keep (docs/27, HTML bloğu): rebuilt
 * from an allow list, never filtered. Layout, colour, type and borders
 * only; a value of plain characters, its functions colours and `calc`.
 * Anything else (a backslash escape, an at-rule, a `url()`, `expression`,
 * an unknown property, a position that floats over the mail client's own
 * screen) leaves the declaration out; what is kept is written again from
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
  return `${property}:${value}`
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
  const kept = text
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map(declaration)
    .filter((part): part is string => part !== null)
  return kept.length > 0 ? kept.join(";") : null
}
