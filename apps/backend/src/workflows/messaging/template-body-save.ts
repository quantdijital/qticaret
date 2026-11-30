import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { MessageLocale } from "../../lib/errors/messages"
import { DEFAULT_MESSAGE_LOCALE } from "../../lib/messaging/locale"
import { previewVars } from "../../lib/messaging/preview"
import { MESSAGING_MODULE } from "../../modules/messaging"
import type MessagingModuleService from "../../modules/messaging/service"
import { previewFactsOf } from "./preview"
import { checkTemplateBody, renderTemplateBody, requireBodyTemplate } from "./template-body"
import { sendTextsOf } from "./template-texts"

/**
 * A customer message's e-mail layout kept and drawn before it is kept
 * (docs/27 M3, işlem gövdeleri). Checked as a send would need it: the
 * template's parts each once, nothing commercial, the template's tokens
 * only, pictures from the media library.
 */

type Container = Pick<MedusaContainer, "resolve">

export interface SaveTemplateBodyInput {
  template: string
  /** The layout; null brings the classic one back ("Varsayılana dön"). */
  body: unknown
  actor_id: string | null
  locale?: MessageLocale
}

interface Saved {
  template: string
  locale: MessageLocale
  before: Record<string, unknown> | null
  by: string | null
}

export const saveTemplateBodyStep = createStep(
  "messaging-save-template-body",
  async (input: SaveTemplateBodyInput, { container }) => {
    const template = requireBodyTemplate(input.template)
    const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
    const locale = input.locale ?? DEFAULT_MESSAGE_LOCALE
    const before = await messaging.templateTextOf(template.name, locale)
    const doc =
      input.body === null ? null : await checkTemplateBody(container, template, input.body)
    await messaging.saveTemplateBody(template.name, doc, input.actor_id, locale)
    return new StepResponse<undefined, Saved>(undefined, {
      template: template.name,
      locale,
      before: before?.body ?? null,
      by: before?.updated_by ?? null,
    })
  },
  async (saved, { container }) => {
    if (!saved) {
      return
    }
    await container
      .resolve<MessagingModuleService>(MESSAGING_MODULE)
      .saveTemplateBody(saved.template, saved.before, saved.by, saved.locale)
  }
)

/** A customer message's e-mail laid out, or put back to the classic layout, in a language. */
export const saveTemplateBodyWorkflow = createWorkflow(
  "messaging-save-template-body",
  (input: SaveTemplateBodyInput) => new WorkflowResponse(saveTemplateBodyStep(input))
)

export interface BodyDraftRender {
  subject: string
  preheader: string
  html: string
  text: string
  bytes: number
  clipped: boolean
}

/**
 * The editor's live preview (POST …/customer-messages/:name/render): the
 * layout as typed, checked as a save checks it, drawn with the template's
 * made-up sample and the shop's saved words in that language, prices and
 * all from the sample, never from the request. Nothing is kept or sent.
 */
export async function renderTemplateBodyDraft(
  container: Container,
  input: { template: string; body: unknown; locale?: MessageLocale }
): Promise<BodyDraftRender> {
  const template = requireBodyTemplate(input.template)
  const locale = input.locale ?? DEFAULT_MESSAGE_LOCALE
  const [doc, { brand, facts }, texts] = await Promise.all([
    checkTemplateBody(container, template, input.body),
    previewFactsOf(container),
    sendTextsOf(container, template.name, locale),
  ])
  const rendered = await renderTemplateBody(container, {
    template,
    doc,
    vars: previewVars(template, facts),
    brand,
    own: texts.own,
    locale,
  })
  return {
    subject: rendered.subject,
    preheader: rendered.preheader,
    html: rendered.html,
    text: rendered.text,
    bytes: rendered.bytes,
    clipped: rendered.clipped,
  }
}
