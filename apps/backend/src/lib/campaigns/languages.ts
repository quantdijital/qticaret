import type { MessageLocale } from "../errors/messages"
import { hasContent, isEmailDesign } from "../email-design/schema"
import { DEFAULT_MESSAGE_LOCALE, MESSAGE_LOCALES, isMessageLocale } from "../messaging/locale"

/**
 * A campaign in its recipients' languages (docs/27 M3 left-over 3,
 * adr/0089's rule): Turkish is the campaign's own fields; every other
 * storefront language has its subject, preview line and body (an e-mail)
 * or its text (an SMS) under `translations`. A recipient gets the content
 * of their language (their account's, fixed when the campaign first
 * sends); one whose language it lacks gets nothing (`skip`, the default:
 * Turkish never goes to an English reader unasked) or the Turkish
 * (`source`). The same rule for both channels.
 */

export const CAMPAIGN_UNTRANSLATED = ["skip", "source"] as const
export type CampaignUntranslated = (typeof CAMPAIGN_UNTRANSLATED)[number]

/** The languages a campaign is written in besides Turkish. */
export const CAMPAIGN_TRANSLATION_LOCALES: readonly MessageLocale[] = MESSAGE_LOCALES.filter(
  (locale) => locale !== DEFAULT_MESSAGE_LOCALE
)

/** One language's e-mail, and its text for an SMS campaign. */
export interface CampaignTranslation {
  subject: string | null
  preheader: string | null
  body: unknown
  /** An SMS campaign's text; absent in one written before texts had languages. */
  sms?: string | null | undefined
}

export type CampaignTranslations = Partial<Record<MessageLocale, CampaignTranslation | undefined>>

/** What a skipped recipient's row says. */
export const UNTRANSLATED_REASON = "untranslated"

/** Whether a body has something to show: a block e-mail with content, a document with a node. */
export function bodyHasContent(body: unknown): boolean {
  if (!body || typeof body !== "object") {
    return false
  }
  if (isEmailDesign(body)) {
    return hasContent(body)
  }
  const content = (body as { content?: unknown }).content
  return Array.isArray(content) && content.length > 0
}

type Channel = "email" | "sms"

/**
 * A language's content is there when it is whole for the channel: an
 * e-mail's subject and body, an SMS's text. A half-written one is not.
 */
export const translationReady = (
  translation: CampaignTranslation | null | undefined,
  channel: Channel = "email"
): boolean =>
  !!translation &&
  (channel === "sms"
    ? !!translation.sms?.trim()
    : !!translation.subject?.trim() && bodyHasContent(translation.body))

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null)

/** The campaign's stored translations, read defensively (a stored value is JSON). */
export function translationsOf(value: unknown): CampaignTranslations {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {}
  }
  const out: CampaignTranslations = {}
  for (const [locale, entry] of Object.entries(value as Record<string, unknown>)) {
    if (isMessageLocale(locale) && locale !== DEFAULT_MESSAGE_LOCALE && entry) {
      const one = entry as Partial<Record<keyof CampaignTranslation, unknown>>
      out[locale] = {
        subject: textOrNull(one.subject),
        preheader: textOrNull(one.preheader),
        body: one.body ?? null,
        sms: textOrNull(one.sms),
      }
    }
  }
  return out
}

/** The languages the campaign is ready in for its channel, Turkish first. */
export function readyLocales(campaign: {
  channel?: Channel
  translations?: unknown
}): MessageLocale[] {
  const translations = translationsOf(campaign.translations)
  return [
    DEFAULT_MESSAGE_LOCALE,
    ...CAMPAIGN_TRANSLATION_LOCALES.filter((locale) =>
      translationReady(translations[locale], campaign.channel ?? "email")
    ),
  ]
}

export interface LanguagedCampaign {
  channel: Channel
  translations?: unknown
  untranslated?: string | null
}

/**
 * The language of the content a recipient in `locale` gets; null when
 * they get none (no content in their language and the campaign skips).
 */
export function contentLocaleFor(
  campaign: LanguagedCampaign,
  locale: MessageLocale
): MessageLocale | null {
  if (locale === DEFAULT_MESSAGE_LOCALE) {
    return DEFAULT_MESSAGE_LOCALE
  }
  if (translationReady(translationsOf(campaign.translations)[locale], campaign.channel)) {
    return locale
  }
  return campaign.untranslated === "source" ? DEFAULT_MESSAGE_LOCALE : null
}

/** The campaign's fields with its content in `locale` (Turkish: as stored). */
export function contentIn<
  T extends {
    subject: string | null
    preheader: string | null
    body: unknown
    sms_text: string | null
  },
>(campaign: T & { translations?: unknown }, locale: MessageLocale): T {
  if (locale === DEFAULT_MESSAGE_LOCALE) {
    return campaign
  }
  const translation = translationsOf(campaign.translations)[locale]
  if (!translation) {
    return campaign
  }
  return {
    ...campaign,
    subject: translation.subject,
    preheader: translation.preheader,
    body: translation.body,
    sms_text: translation.sms ?? null,
  }
}
