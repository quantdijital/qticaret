import type * as Cleaner from "./html-clean"
import type { CleanHtml } from "./html-clean"

export type { CleanHtml } from "./html-clean"

/**
 * The HTML block's cleaner, loaded the first time a block needs it: jsdom
 * and DOMPurify stay out of every process that saves or draws no HTML
 * block. The text is held to `EMAIL_HTML_MAX_BYTES` before it is parsed.
 */

/** The largest HTML block taken (UTF-8 bytes); Gmail cuts the whole e-mail at ~102 KB. */
export const EMAIL_HTML_MAX_BYTES = 20 * 1024

let cleaner: typeof Cleaner | undefined

export function sanitizeEmailHtml(code: string, link?: (href: string) => string | null): CleanHtml {
  if (Buffer.byteLength(code, "utf8") > EMAIL_HTML_MAX_BYTES) {
    return { html: "", text: "" }
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on first use only
  cleaner ??= require("./html-clean") as typeof Cleaner
  return cleaner.cleanEmailHtml(code, link)
}
