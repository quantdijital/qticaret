import type { MedusaContainer } from "@medusajs/framework/types"
import { LONGEST_NAME, SMS_MAX_PARTS, smsLength } from "../../lib/campaigns/sms"
import type { SmsLength } from "../../lib/campaigns/sms"
import { ValidationError } from "../../lib/errors"
import type { MessageLocale } from "../../lib/errors/messages"
import { contentIn, contentLocaleFor } from "../../lib/campaigns/languages"
import {
  DEFAULT_MESSAGE_LOCALE,
  MESSAGE_LOCALES,
  withMessageLocale,
} from "../../lib/messaging/locale"
import type { Brand } from "../../lib/messaging/templates"
import { brandOf } from "../messaging/brand"
import { personalise, prepareCampaign, renderCampaign } from "./prepare"
import type { PreparedCampaign } from "./prepare"

/** What a text's length is read from: the campaign's text and its utm code. */
export interface SmsSource {
  sms_text: string | null
  utm_campaign: string
}

/**
 * A text's length as it would go now to the recipient whose name makes it
 * longest (adr/0050 §4), made as every send is (prepareCampaign →
 * personalise → renderCampaign): the shop's links with their utm, its name
 * and opt-out line, the longest name for `{ad}`. The save check,
 * `audience-preview` and the preview all count with it, so none can differ
 * from another; a recipient with a shorter name may get a shorter text.
 */
export function longestSms(prepared: PreparedCampaign, brand: Brand): SmsLength {
  const rendered = renderCampaign("sms", personalise(prepared, LONGEST_NAME), brand, null)
  return smsLength(rendered.channel === "sms" ? rendered.text : "")
}

/**
 * The parts of a campaign's text at its longest, the shop read now; in
 * `locale` its opt-out line is that language's (docs/27 M3).
 */
export async function smsPartsOf(
  container: MedusaContainer,
  source: SmsSource,
  locale: MessageLocale = DEFAULT_MESSAGE_LOCALE
): Promise<number> {
  const [brand, prepared] = await Promise.all([
    brandOf(container),
    withMessageLocale(locale, () =>
      prepareCampaign(container, {
        channel: "sms",
        subject: null,
        preheader: null,
        body: null,
        sms_text: source.sms_text,
        utm_campaign: source.utm_campaign,
      })
    ),
  ])
  return longestSms(prepared, brand).parts
}

/** A campaign's texts in every language: its own, its translations, its rule for the rest. */
export interface LanguagedSmsSource extends SmsSource {
  translations?: unknown
  untranslated?: string | null | undefined
}

/** One language's text as it goes: the recipient's language, the text and where it is written. */
export interface SmsVariant {
  locale: MessageLocale
  sms_text: string | null
  field: string
}

/**
 * Every text the campaign would send (docs/27 M3): for each language its
 * recipients may read, the content they get (contentLocaleFor) written in
 * their language's greeting and opt-out line, so a Turkish text sent to an
 * English reader (`untranslated: "source"`) is counted with the English
 * line. `field` is where the text was written.
 */
export function smsVariantsOf(campaign: LanguagedSmsSource): SmsVariant[] {
  const languaged = {
    channel: "sms" as const,
    translations: campaign.translations,
    untranslated: campaign.untranslated ?? null,
  }
  const variants: SmsVariant[] = []
  for (const locale of MESSAGE_LOCALES) {
    const content = contentLocaleFor(languaged, locale)
    if (content === null) {
      continue
    }
    const { sms_text } = contentIn(
      { subject: null, preheader: null, body: null, sms_text: campaign.sms_text, ...languaged },
      content
    )
    const field = content === DEFAULT_MESSAGE_LOCALE ? "sms_text" : `translations.${content}.sms`
    variants.push({ locale, sms_text, field })
  }
  return variants
}

/** The most parts any recipient's text takes at its longest, and where that text is written. */
export async function longestSmsOf(
  container: MedusaContainer,
  campaign: LanguagedSmsSource
): Promise<{ parts: number; field: string } | null> {
  let longest: { parts: number; field: string } | null = null
  for (const variant of smsVariantsOf(campaign)) {
    if (!variant.sms_text) {
      continue
    }
    const parts = await smsPartsOf(
      container,
      { sms_text: variant.sms_text, utm_campaign: campaign.utm_campaign },
      variant.locale
    )
    if (!longest || parts > longest.parts) {
      longest = { parts, field: variant.field }
    }
  }
  return longest
}

/** Refuses a campaign whose text in any recipient's language is past three parts (docs/27 M3). */
export async function assertCampaignSmsFits(
  container: MedusaContainer,
  campaign: LanguagedSmsSource
): Promise<void> {
  for (const variant of smsVariantsOf(campaign)) {
    await assertSmsFits(
      container,
      { sms_text: variant.sms_text, utm_campaign: campaign.utm_campaign },
      variant.locale,
      variant.field
    )
  }
}

/** Refuses a text longer than three parts at its longest (adr/0050 §4), in its language. */
export async function assertSmsFits(
  container: MedusaContainer,
  source: SmsSource,
  locale: MessageLocale = DEFAULT_MESSAGE_LOCALE,
  field = "sms_text"
): Promise<void> {
  if (source.sms_text && (await smsPartsOf(container, source, locale)) > SMS_MAX_PARTS) {
    throw new ValidationError("campaigns.sms_too_long", { field })
  }
}
