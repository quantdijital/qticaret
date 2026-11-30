import type { MedusaContainer } from "@medusajs/framework/types"
import type { MessageLocale } from "../../lib/errors/messages"
import { ValidationError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import { socialLinks } from "../../lib/email-design/resolve"
import {
  assertKnownTokens,
  ownBlocks,
  parseTransactionalDesign,
  storedTransactionalDesign,
} from "../../lib/email-design/transactional"
import type { TransactionalDesign } from "../../lib/email-design/transactional"
import { renderTransactional, transactionalLink } from "../../lib/email-design/transactional-render"
import type { TransactionalRender } from "../../lib/email-design/transactional-render"
import { editableTemplate } from "../../lib/messaging/editable/registry"
import { fillTemplateText, tokenValues } from "../../lib/messaging/editable/texts"
import type { OwnTexts } from "../../lib/messaging/editable/types"
import { withMessageLocale } from "../../lib/messaging/locale"
import { isLockedBodyTemplate } from "../../lib/messaging/locked-bodies"
import type { Brand, EmailContent, MessageTemplate } from "../../lib/messaging/templates"
import type { BodyParts } from "../../lib/messaging/templates/parts"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { LegalSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { emailBrandRead } from "../email-design/records"
import { mediaOf } from "../content/rules"

/**
 * A customer message's e-mail laid out in blocks (docs/27 M3, işlem
 * gövdeleri): which templates offer it, the layout a send uses in its
 * language, the check a save makes, and the e-mail drawn from it. A
 * template without a saved layout sends its classic e-mail, unchanged.
 */

type Container = Pick<MedusaContainer, "resolve">

type WithBody = MessageTemplate<unknown> & {
  body: BodyParts<unknown>
  editable: NonNullable<MessageTemplate<unknown>["editable"]>
}

/**
 * The customer message whose e-mail may be laid out: transactional,
 * editable, in parts, and not a security e-mail (`LOCKED_BODY_TEMPLATES`:
 * a one-time link or code anyone can have sent). Null also makes a send
 * ignore a layout stored for a locked one: its classic e-mail goes.
 */
export function bodyTemplate(name: string): WithBody | null {
  const template = editableTemplate(name)
  return template?.body &&
    template.kind === "transactional" &&
    template.email &&
    !isLockedBodyTemplate(name)
    ? (template as WithBody)
    : null
}

/** A layout as a save takes it: the template's parts, no commercial block, known tokens, own pictures. */
export async function checkTemplateBody(
  container: Container,
  template: WithBody,
  value: unknown
): Promise<TransactionalDesign> {
  const doc = parseTransactionalDesign(value, template.body.names)
  assertKnownTokens(doc, Object.keys(template.editable.tokens))
  const images = ownBlocks(doc).blocks.flatMap((each) => (each.kind === "image" ? [each.src] : []))
  await mediaOf(container as MedusaContainer, images, "body")
  return doc
}

/**
 * The e-mail drawn from a layout for these values, in `locale`: the
 * template's parts with its words (the shop's `own` where it wrote them),
 * the shop's blocks with the template's `{belirteç}`s filled.
 */
export async function renderTemplateBody(
  container: Container,
  input: {
    template: WithBody
    doc: TransactionalDesign
    vars: unknown
    brand: Brand
    own: OwnTexts
    locale: MessageLocale
  }
): Promise<TransactionalRender> {
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const [emailBrand, legal] = await Promise.all([
    emailBrandRead(container, input.brand),
    settings.getSection("legal") as Promise<unknown> as Promise<LegalSettings>,
  ])
  const { template, vars, brand, locale } = input
  return withMessageLocale(locale, () => {
    const built = template.body.build(vars, brand, { unsubscribeUrl: null, own: input.own })
    const values = tokenValues(template.editable, vars, brand)
    return renderTransactional({
      doc: input.doc,
      built,
      brand: emailBrand,
      lookups: {
        link: (href) => transactionalLink(href, brand.storefrontUrl),
        fill: (text) => fillTemplateText(text, values),
        social: socialLinks(legal.same_as),
      },
      lang: locale,
    })
  })
}

/**
 * A send's e-mail from the shop's saved layout; null sends the classic
 * one: no layout, one the template no longer takes, or a drawing that
 * failed (logged). The message matters more than its layout.
 */
export async function designedEmail(
  container: Container,
  input: {
    name: string
    stored: unknown
    vars: unknown
    brand: Brand
    own: OwnTexts
    locale: MessageLocale
  }
): Promise<EmailContent | null> {
  const template = bodyTemplate(input.name)
  const doc = template ? storedTransactionalDesign(input.stored, template.body.names) : null
  if (!template || !doc) {
    return null
  }
  try {
    const rendered = await renderTemplateBody(container, { ...input, template, doc })
    return { subject: rendered.subject, html: rendered.html, text: rendered.text }
  } catch (error) {
    logger.warn({
      event: "messaging.body_unrendered",
      template: input.name,
      err: errorSummary(error),
    })
    return null
  }
}

/** The named template with a layout, or a refusal for one without. */
export function requireBodyTemplate(name: string): WithBody {
  const template = bodyTemplate(name)
  if (!template) {
    throw new ValidationError("email_design.body_not_editable", { field: "body" })
  }
  return template
}
