// Invisible format characters (bidi overrides, zero-width spaces, BOM); the emoji joiner stays
const FORMAT_CHARACTERS = new RegExp("(?!\\u200d)\\p{Cf}", "gu")

/** A header's text on one line (the shop's `headerText`). */
export const headerText = (value: string, max: number): string =>
  value
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .replace(FORMAT_CHARACTERS, "")
    .trim()
    .slice(0, max)
