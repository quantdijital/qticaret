/**
 * A country code as stored: trimmed and lower-case. Every check of an
 * address's country reads it through here, so `" TR\n"` is Turkey for each
 * of them alike (the payment providers trim it too; PR #561 review).
 */
export const normalizeCountryCode = (code: string | null | undefined): string =>
  typeof code === "string" ? code.trim().toLowerCase() : ""

/** Exactly two letters a-z, after normalizing. */
export const isCountryCode = (code: string): boolean => /^[a-z]{2}$/.test(code)

/** Turkey's code (an empty or missing code is no country, not Turkey). */
export const isTurkeyCountry = (code: string | null | undefined): boolean =>
  normalizeCountryCode(code) === "tr"
