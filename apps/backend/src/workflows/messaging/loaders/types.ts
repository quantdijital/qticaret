import type { MessageLocale } from "../../../lib/errors/messages"
import { DEFAULT_MESSAGE_LOCALE, GREETINGS } from "../../../lib/messaging/locale"
import { readsAsLink } from "../../../lib/text/link-like"
import type { MessageChannel } from "../../../lib/messaging/recipients"
import { fromMedusaAmount } from "../../../lib/money"
import type { MedusaAmount } from "../../../lib/money"

/** Where a message may go: the order's e-mail and phone, a customer's. */
export type MessageRecipients = Partial<Record<MessageChannel, string | null>>

/** A template's values as read from its resource, and its recipients. */
export interface Loaded<V> {
  vars: V
  recipients: MessageRecipients
  receiverId: string | null
  resourceType: string
  /** Channels this message may not use (a checkout's texts held, F10 M9). */
  held?: MessageChannel[]
  /** The order's language, when it is not Turkish (docs/24 E2). */
  locale?: MessageLocale
}

/** `{ locale }` for a language other than Turkish, else nothing: a Turkish send stays as it was. */
export const localeField = (locale: MessageLocale): { locale?: MessageLocale } =>
  locale === DEFAULT_MESSAGE_LOCALE ? {} : { locale }

/** The first value with text in it, trimmed; null when none has any. */
export function firstText(...values: (string | null | undefined)[]): string | null {
  for (const value of values) {
    const text = value?.trim() ?? ""
    if (text !== "") {
      return text
    }
  }
  return null
}

// A shopper types their name and address at checkout, and an order's e-mail
// may be anyone's: what reads as a link or an address is not repeated in a
// message the shop sends, so nobody can write one to a stranger in its name
/** A name as a message may greet with it: short, and nothing that reads as a link. */
export function personName(value: string | null | undefined): string | null {
  const name = firstText(value)
  return name && name.length <= 40 && !readsAsLink(name) && !/\d/.test(name) ? name : null
}

/** An address line as a message repeats it; null when it reads as a link. */
export function addressLine(value: string): string | null {
  const line = value.trim().slice(0, 120)
  return line === "" || /:\/\/|www\.|@/i.test(line) ? null : line
}

/** How a message greets a shopper whose first name it does not have. */
export const GREETING = GREETINGS.tr

/** The same, in the order's language. */
export const greetingIn = (locale: MessageLocale): string => GREETINGS[locale]

/** Lira as a Turkish shopper reads it: `₺1.234,50`. */
export const lira = (amount: MedusaAmount): string =>
  new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(
    fromMedusaAmount(amount, { allowRounding: true }) / 100
  )
