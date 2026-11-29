import { AsyncLocalStorage } from "node:async_hooks"
import type { MessageLocale } from "../errors/messages"

/**
 * The language a customer's message is written in (docs/24 §3 E, E2): the
 * order's, as checkout recorded it on the cart (`qt_locale`, server-written;
 * Medusa copies the cart's metadata to its order). Turkish is the default:
 * an order without the key, or with a language the catalog has no texts
 * for, is written to in Turkish as before.
 */

/** The cart's and its order's language, written by the server alone (`qt_` is refused from a storefront). */
export const ORDER_LOCALE_KEY = "qt_locale"

/** The catalog's default language, and every message's until a send names another. */
export const DEFAULT_MESSAGE_LOCALE: MessageLocale = "tr"

const MESSAGE_LOCALES: readonly MessageLocale[] = ["tr", "en"]

export const isMessageLocale = (value: unknown): value is MessageLocale =>
  typeof value === "string" && (MESSAGE_LOCALES as readonly string[]).includes(value)

type Metadata = Record<string, unknown> | null | undefined

/**
 * The language recorded on the first of these that has one (the order's
 * metadata, then its cart's); Turkish when none has a language we write in.
 */
export function messageLocaleOf(...metadata: Metadata[]): MessageLocale {
  for (const each of metadata) {
    const value = each?.[ORDER_LOCALE_KEY]
    if (isMessageLocale(value)) {
      return value
    }
  }
  return DEFAULT_MESSAGE_LOCALE
}

const current = new AsyncLocalStorage<MessageLocale>()

/**
 * Renders `render` in `locale`: every catalog text it reads (`messageText`)
 * and the e-mail's `lang` follow it. Rendering is one synchronous pass, so
 * the language never leaks into another send.
 */
export function withMessageLocale<T>(locale: MessageLocale, render: () => T): T {
  return current.run(locale, render)
}

/** The language the current render is in; Turkish outside one. */
export const currentMessageLocale = (): MessageLocale =>
  current.getStore() ?? DEFAULT_MESSAGE_LOCALE

/** BCP 47 tags dates are written with, per language. */
export const DATE_LOCALE_TAGS: Readonly<Record<MessageLocale, string>> = {
  tr: "tr-TR",
  en: "en-GB",
}

/** How a message greets a shopper whose first name it does not have, per language. */
export const GREETINGS: Readonly<Record<MessageLocale, string>> = {
  tr: "Değerli müşterimiz",
  en: "Dear customer",
}
