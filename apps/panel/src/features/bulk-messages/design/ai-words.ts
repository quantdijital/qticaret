/**
 * A suggestion's paragraphs as a text block takes them (PR #584 güvenlik
 * incelemesi, D2): any address in them taken out before the shop sees or
 * accepts them. The model reads the campaign's own words, which could
 * carry an address someone slipped in; a link in the e-mail is the shop's
 * own choice, made with the editor's link button, never the model's.
 */

const ADDRESS = [
  // https://…, http://…, and any scheme a model might write (ftp:, javascript:)
  /\b[a-z][a-z0-9+.-]*:\/\/\S+/giu,
  /\bwww\.\S+/giu,
  // A host with a path: kotu.example/giris
  /\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/\S*/giu,
  // A mail link (no "//" after its scheme)
  /\bmailto:\S+/giu,
]

/** One paragraph without its addresses, its spaces tidied; empty when nothing else was in it. */
export function withoutAddresses(text: string): string {
  return ADDRESS.reduce((each, pattern) => each.replace(pattern, " "), text)
    .replace(/\s+([.,;:!?])/gu, "$1")
    .replace(/[ \t]{2,}/gu, " ")
    .trim()
}

/** The paragraphs a text block takes from a suggestion: no addresses, no empty paragraph left. */
export const suggestedParagraphs = (paragraphs: readonly string[]): string[] =>
  paragraphs.map(withoutAddresses).filter((text) => text !== "")
