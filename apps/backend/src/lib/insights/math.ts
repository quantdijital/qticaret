/** Small arithmetic the rules share: changes as ratios, rounded for the answer. */

/** `(current - previous) / previous`; null when there was nothing before. */
export const changeOf = (current: number, previous: number): number | null =>
  previous > 0 ? (current - previous) / previous : null

/** A ratio to three places (a percent with one decimal). */
export const ratio = (value: number): number => Math.round(value * 1000) / 1000

/** Lira to the kuruş. */
export const lira = (value: number): number => Math.round(value * 100) / 100

/** `part / whole`, 0 for an empty whole. */
export const shareOf = (part: number, whole: number): number => (whole > 0 ? part / whole : 0)
