/**
 * A 404's counter key (docs/24 §3 B-4): the storefront language it was
 * asked in, then its path. A checked storefront language has no `|`, so
 * the first one splits the two; a path may hold any.
 */
export const notFoundKey = (locale: string, path: string): string => `${locale}|${path}`

/** The language and the path a `notFoundKey` was made of. */
export function notFoundKeyParts(key: string): [locale: string, path: string] {
  const bar = key.indexOf("|")
  return [key.slice(0, bar), key.slice(bar + 1)]
}
