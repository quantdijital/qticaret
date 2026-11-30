import { Modules } from "@medusajs/framework/utils"
import type { MessageLocale } from "../../lib/errors/messages"
import { errorSummary, logger } from "../../lib/logging"
import { DEFAULT_MESSAGE_LOCALE, withMessageLocale } from "../../lib/messaging/locale"
import { normalizeRecipient } from "../../lib/messaging/recipients"
import type { MessageChannel } from "../../lib/messaging/recipients"
import { MESSAGE_TEMPLATES } from "../../lib/messaging/templates"
import type {
  Brand,
  EmailContent,
  EmailContext,
  MessageTemplate,
  MessageTemplateName,
} from "../../lib/messaging/templates"
import { unsubscribePageUrl, unsubscribeUrl } from "../../lib/messaging/unsubscribe"
import { MESSAGING_MODULE } from "../../modules/messaging"
import type { MessageSkipReason } from "../../modules/messaging/models/message-skip"
import type MessagingModuleService from "../../modules/messaging/service"
import { brandOf } from "./brand"
import { channelReady, clearSkip, creditsSpent, noteSkip, shownInHistory } from "./deliver-parts"
import type { Container, NotificationRows } from "./deliver-parts"
import { senderAddress } from "./sender-domain"
import { designedEmail } from "./template-body"
import { sendTextsOf } from "./template-texts"
import { withinQuota } from "./quota"
import { measureEmail } from "../email-metrics/measure"
import type { MessageRecipients } from "./loaders/types"

export type SendOutcome =
  | "sent"
  | "duplicate"
  | "channel_off"
  | "invalid_recipient"
  | "suppressed"
  | "no_consent"
  | "over_quota"
  // docs/27 M2: the relay refused a marketing e-mail, the shop's credits spent
  | "no_credits"
  | "failed"
  // The shop turned the message off (adr/0036 Ek 2026-11-10)
  | "template_off"

type Templates = typeof MESSAGE_TEMPLATES
export type VarsOf<N extends MessageTemplateName> = Templates[N]["sample"]

export interface DeliverInput<N extends MessageTemplateName> {
  template: N
  resource: { type: string; id: string }
  recipients: MessageRecipients
  receiverId: string | null
  vars: VarsOf<N>
  /** Sets one send apart from another of the same template and resource (a second reset). */
  key?: string
  /** Channels held back for this send (a checkout's texts from a flooding address, F10 M9). */
  held?: MessageChannel[]
  /** The order's language (docs/24 E2); Turkish when absent. */
  locale?: MessageLocale
}

/**
 * The message in its language (docs/24 E2). `context.own` must be the
 * shop's words in that language (`sendTextsOf(…, locale)`, E3): none
 * reads the catalog's.
 */
export function render<N extends MessageTemplateName>(
  name: N,
  channel: MessageChannel,
  vars: VarsOf<N>,
  brand: Brand,
  context: EmailContext,
  locale: MessageLocale = DEFAULT_MESSAGE_LOCALE
) {
  // The registry pairs each name with its own variables; TypeScript cannot follow N through it
  const template = MESSAGE_TEMPLATES[name] as MessageTemplate<VarsOf<N>>
  const own = context.own
  if (channel === "email" && template.email) {
    const email = template.email
    return withMessageLocale(locale, () => email(vars, brand, { ...context, own }))
  }
  if (channel === "sms" && template.sms) {
    const sms = template.sms
    return { text: withMessageLocale(locale, () => sms(vars, brand, own)) }
  }
  throw new Error(`messaging: ${name} has no ${channel} form`)
}

/**
 * Sends a template's message on each of its channels the recipient has
 * an address for (adr/0036). In order: the channel is on, the address is
 * one, it is not suppressed, a commercial message has consent, the channel
 * is not held, and a new send fits the day's quota; then Medusa sends it
 * once per template, channel, resource and key. What is not sent
 * is logged with its reason and a masked address, and noted for the
 * panel's history (F12.8); nothing logs the message itself. A provider's
 * failure is logged and left for the retry.
 */
export async function deliver<N extends MessageTemplateName>(
  container: Container,
  input: DeliverInput<N>
): Promise<Partial<Record<MessageChannel, SendOutcome>>> {
  const template = MESSAGE_TEMPLATES[input.template]
  const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
  const outcomes: Partial<Record<MessageChannel, SendOutcome>> = {}
  // The shop's own words, or the message turned off: its choice, not a story for the history
  const texts = await sendTextsOf(container, template.name, input.locale)
  if (texts.off) {
    for (const channel of template.channels) {
      if (input.recipients[channel]) {
        logger.info({
          event: "messaging.not_sent",
          template: template.name,
          channel,
          resource_id: input.resource.id,
          reason: "template_off",
        })
        outcomes[channel] = "template_off"
      }
    }
    return outcomes
  }
  let brand: Brand | null = null
  for (const channel of template.channels) {
    const address = input.recipients[channel]
    if (!address) {
      continue
    }
    const fields = { template: template.name, channel, resource_id: input.resource.id }
    const key = [template.name, channel, input.resource.id, input.key].filter(Boolean).join(":")
    const notifications = container.resolve(Modules.NOTIFICATION)
    const rows = notifications as unknown as NotificationRows
    // Gone out already: whatever holds a send now, this one is not a message not sent
    const [previous] = await rows.listNotifications(
      { idempotency_key: key },
      { take: 1, select: ["id", "status"] }
    )
    if (previous && previous.status !== "failure") {
      outcomes[channel] = "duplicate"
      continue
    }
    const notSent = async (reason: MessageSkipReason, masked?: string) => {
      logger.info({ event: "messaging.not_sent", ...fields, reason, to: masked ?? null })
      outcomes[channel] = reason
      // A shop without an SMS account sends no texts: its choice, not each message's story
      if (
        shownInHistory(template.name, input) &&
        !(reason === "channel_off" && channel === "sms")
      ) {
        await noteSkip(messaging, {
          send_key: key,
          template: template.name,
          channel,
          reason,
          resource_type: input.resource.type,
          resource_id: input.resource.id,
          receiver_id: input.receiverId,
          recipient_masked: masked ?? null,
        })
      }
    }
    if (!(await channelReady(container, channel))) {
      await notSent("channel_off")
      continue
    }
    const to = normalizeRecipient(channel, address)
    const recipient = messaging.recipientOf(channel, address)
    if (!to || !recipient) {
      await notSent("invalid_recipient")
      continue
    }
    if (await messaging.isSuppressed(channel, to)) {
      await notSent("suppressed", recipient.masked)
      continue
    }
    if (template.kind === "commercial" && (await messaging.consentOf(channel, to)) !== "granted") {
      await notSent("no_consent", recipient.masked)
      continue
    }
    if (input.held?.includes(channel)) {
      await notSent("over_quota", recipient.masked)
      continue
    }
    if (previous) {
      // Medusa 2.21.2 sends a failed key again under an id it never stores, then fails
      // to record the result: a failed attempt is cleared and sent as a new one
      await rows.deleteNotifications([previous.id])
    }
    if (!(await withinQuota(container, channel, recipient.hash, template))) {
      await notSent("over_quota", recipient.masked)
      continue
    }
    brand ??= await brandOf(container)
    // A commercial e-mail carries its recipient's way out: in the body the
    // storefront's page when the shop has a host (adr/0038 Ek 2026-11-02), in
    // the headers the backend's one-click address a mail client POSTs to
    const commercialMail = template.kind === "commercial" && channel === "email"
    const leave = commercialMail ? unsubscribeUrl(recipient.hash) : null
    const leavePage = commercialMail
      ? unsubscribePageUrl(recipient.hash, brand.storefrontUrl, input.locale)
      : null
    // docs/27 M3: the shop's own layout of a transactional e-mail, else the classic one
    const designed =
      channel === "email" && texts.design
        ? await designedEmail(container, {
            name: template.name,
            stored: texts.design,
            vars: input.vars,
            brand,
            own: texts.own,
            locale: input.locale ?? DEFAULT_MESSAGE_LOCALE,
          })
        : null
    const content =
      designed ??
      render(
        input.template,
        channel,
        input.vars,
        brand,
        { unsubscribeUrl: leavePage, own: texts.own },
        input.locale
      )
    // docs/27 M5: a marketing e-mail's open pixel and links through the redirect
    const measured = commercialMail
      ? await measureEmail(container, content as EmailContent, {
          template: template.name,
          key: input.key,
          recipientHash: recipient.hash,
          keep: [leave, leavePage],
        })
      : null
    try {
      const created = await notifications.createNotifications([
        {
          to,
          channel,
          template: template.name,
          // Ids only: the rendered message is never stored
          data: { resource_type: input.resource.type, resource_id: input.resource.id },
          content: measured?.content ?? content,
          provider_data:
            channel === "email"
              ? {
                  from_email: await senderAddress(container),
                  from_name: brand.shopName,
                  reply_to: brand.contactEmail,
                  ...(leave ? { list_unsubscribe: leave } : {}),
                  // docs/27 M1: the relay's stream (SES configuration set)
                  stream: template.kind === "commercial" ? "marketing" : "transactional",
                }
              : { commercial: template.kind === "commercial" },
          trigger_type: template.name,
          resource_type: input.resource.type,
          resource_id: input.resource.id,
          receiver_id: input.receiverId,
          idempotency_key: key,
        },
      ])
      outcomes[channel] = created.length > 0 ? "sent" : "duplicate"
      if (created.length > 0) {
        await clearSkip(messaging, key)
        await measured?.sent()
      }
    } catch (error) {
      logger.warn({
        event: "messaging.send_failed",
        ...fields,
        to: recipient.masked,
        err: errorSummary(error),
      })
      outcomes[channel] = creditsSpent(error) ? "no_credits" : "failed"
    }
  }
  return outcomes
}
