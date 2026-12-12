const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  // WooCommerce's stock notes: "Kahverengi (1&rarr;0)"
  rarr: "→",
  larr: "←",
  times: "×",
  ndash: "–",
  mdash: "—",
  hellip: "…",
}

/**
 * A WooCommerce line's text as the old shop stored it, its characters
 * written as HTML entities ("&#8378;35" for "₺35"): read back as text,
 * never parsed as HTML.
 */
export function plainText(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code.startsWith("#")) {
      const point =
        code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : Number(code.slice(1))
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : whole
    }
    return NAMED[code.toLowerCase()] ?? whole
  })
}
