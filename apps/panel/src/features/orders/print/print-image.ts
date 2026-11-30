/** The settings preview's stand-in picture: a light grey square, drawn without a product. */
export const SAMPLE_PICTURE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4" fill="silver"/></svg>'
  )

/**
 * A product picture's address the slip loads: an `https:` one alone (and
 * the preview's own stand-in), else none.
 */
export function printableImage(url: string | null | undefined): string | null {
  if (!url) {
    return null
  }
  if (url === SAMPLE_PICTURE) {
    return url
  }
  try {
    return new URL(url).protocol === "https:" ? url : null
  } catch {
    return null
  }
}
