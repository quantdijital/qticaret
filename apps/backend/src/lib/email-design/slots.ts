import { fillName } from "../campaigns/tokens"
import { escapeXml } from "../clients/xml"

/**
 * A block e-mail is compiled once (MJML is asynchronous, a message
 * template is not) and a recipient's own values go into slots at send
 * time: their way out and their first name (`{ad}`). The HTML takes them
 * escaped, the text as they are.
 */

/** Where the recipient's unsubscribe address goes: a host that never resolves (RFC 2606). */
export const UNSUBSCRIBE_SLOT = "https://unsubscribe.invalid/qt-slot"

export interface CompiledDesign {
  html: string
  text: string
}

/** The recipient's way out in its slot; with none (no storefront address yet) the link leads nowhere. */
export function withUnsubscribe(design: CompiledDesign, url: string | null): CompiledDesign {
  const to = url && /^https?:\/\/[^\s"<>]+$/i.test(url) ? url : "#"
  return {
    html: design.html.split(escapeXml(UNSUBSCRIBE_SLOT)).join(escapeXml(to)),
    text: design.text.split(UNSUBSCRIBE_SLOT).join(to),
  }
}

/** The recipient's first name for `{ad}`: escaped in the HTML, as it is in the text. */
export const withName = (design: CompiledDesign, name: string): CompiledDesign => ({
  html: fillName(design.html, escapeXml(name)),
  text: fillName(design.text, name),
})
