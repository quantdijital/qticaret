import type { CheckedTexts } from "../../lib/messaging/editable/check"
import { ownTextsOf } from "../../lib/messaging/editable/check"
import type { EditSpec, OwnTexts } from "../../lib/messaging/editable/types"
import { DEFAULT_MESSAGE_LOCALE } from "../../lib/messaging/locale"
import type { MessageLocale } from "../../lib/errors/messages"
import type { TemplateTextRow } from "../../modules/messaging/types"

/** What a send uses: whether the shop turned the message off, and its own words. */
export interface SendTexts {
  off: boolean
  own: OwnTexts
  /** The e-mail's layout as saved (docs/27 M3, `sendDesignFrom`); none: the classic layout. */
  design?: unknown
}

/** A kept row as the checks read it: its switch and its five fields. */
export const checkedOf = (row: TemplateTextRow | null): CheckedTexts | null =>
  row
    ? {
        enabled: row.enabled,
        subject: row.subject,
        preheader: row.preheader,
        heading: row.heading,
        intro: row.intro,
        sms: row.sms,
      }
    : null

/**
 * The words a send in `locale` uses (docs/24 E3). The switch is the
 * Turkish row's in every language. A Turkish send reads the Turkish row's
 * words, as before. Another language reads its own row's words only when
 * a person approved them (adr/0089 §4); else the platform's words in that
 * language: the shop's Turkish never goes into an English message.
 */
export function sendTextsFrom(
  spec: Pick<EditSpec<unknown>, "required" | "switchedIn">,
  locale: MessageLocale,
  source: TemplateTextRow | null,
  language: TemplateTextRow | null
): SendTexts {
  const off = !spec.required && !spec.switchedIn && source?.enabled === false
  if (locale === DEFAULT_MESSAGE_LOCALE) {
    return { off, own: ownTextsOf(checkedOf(source)) }
  }
  const approved = language?.locale === locale && language.translation_status === "approved"
  return { off, own: approved ? ownTextsOf(checkedOf(language)) : {} }
}

/**
 * The layout a send in `locale` uses (adr/0089): a Turkish send the
 * Turkish row's; another language its own row's, else the classic layout,
 * never the Turkish one (the shop's Turkish blocks never go into an
 * English message, as its words do not).
 */
export const sendDesignFrom = (
  locale: MessageLocale,
  source: TemplateTextRow | null,
  language: TemplateTextRow | null
): unknown => (locale === DEFAULT_MESSAGE_LOCALE ? source?.body : language?.body) ?? null
