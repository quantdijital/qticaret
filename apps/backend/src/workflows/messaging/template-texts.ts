import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { errorSummary, logger } from "../../lib/logging"
import type { MessageLocale } from "../../lib/errors/messages"
import { checkOwnTexts } from "../../lib/messaging/editable/check"
import type { CheckedTexts, TextsInput } from "../../lib/messaging/editable/check"
import { EDITABLE_TEMPLATES, editableTemplate } from "../../lib/messaging/editable/registry"
import { defaultText, tokenValues } from "../../lib/messaging/editable/texts"
import { traitsOf } from "../../lib/messaging/editable/tokens"
import { TEXT_FIELDS } from "../../lib/messaging/editable/types"
import type { MessageGroup, TextField } from "../../lib/messaging/editable/types"
import { DEFAULT_MESSAGE_LOCALE, withMessageLocale } from "../../lib/messaging/locale"
import { marketingSwitchOn } from "../../lib/marketing-automations/switches"
import { previewVars } from "../../lib/messaging/preview"
import type { MessageChannel } from "../../lib/messaging/recipients"
import type { MessageKind } from "../../lib/messaging/templates"
import type { BodyPart } from "../../lib/messaging/templates/parts"
import { MESSAGING_MODULE } from "../../modules/messaging"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type {
  AutomationSettings,
  MarketingSettings,
} from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import type MessagingModuleService from "../../modules/messaging/service"
import type { TemplateTextRow } from "../../modules/messaging/types"
import { previewFactsOf } from "./preview"
import { bodyTemplate } from "./template-body"
import { checkedOf, sendDesignFrom, sendTextsFrom } from "./template-language"
import type { SendTexts } from "./template-language"

export type { SendTexts } from "./template-language"

type Container = Pick<MedusaContainer, "resolve">

const messagingOf = (container: Container) =>
  container.resolve<MessagingModuleService>(MESSAGING_MODULE)

/** One customer message as the panel lists and edits it (adr/0036 Ek 2026-11-10). */
export interface CustomerMessageView {
  name: string
  kind: MessageKind
  channels: readonly MessageChannel[]
  group: MessageGroup
  /** The language its words are in (docs/24 E3). */
  locale: MessageLocale
  /** Where it is turned on and off: here, nowhere (required), or with its feature's switch. */
  switch: "here" | "required" | "marketing"
  /** Whether it goes; a required one always does. */
  enabled: boolean
  /**
   * The `{belirteç}`s it offers: what each says in the preview, at its
   * longest (the SMS is counted with it, as the save counts), whether it
   * can be empty in a send, and whether a person typed it (UCS-2 risk).
   */
  tokens: {
    name: string
    sample: string
    longest: string
    may_be_empty: boolean
    free_text: boolean
  }[]
  /** Each field the shop may write: the platform's text, the shop's own, the tokens it must keep. */
  fields: {
    field: TextField
    default: string
    text: string | null
    required_tokens: readonly string[]
  }[]
  /**
   * The e-mail's layout in blocks (docs/27 M3): its parts (system blocks)
   * and the layout saved in this language (null: the classic one); null
   * for a message whose layout is fixed.
   */
  body: { parts: readonly BodyPart[]; design: unknown } | null
}

const bodyView = (name: string, row: TemplateTextRow | null): CustomerMessageView["body"] => {
  const template = bodyTemplate(name)
  return template ? { parts: template.body.names, design: row?.body ?? null } : null
}

/**
 * Every customer message, grouped, with the shop's words beside the
 * platform's, in one language (docs/24 E3): the platform's words, the
 * samples and the shop's words are that language's; the switch is the
 * Turkish row's in every language.
 */
export async function customerMessageViews(
  container: Container,
  locale: MessageLocale = DEFAULT_MESSAGE_LOCALE
): Promise<CustomerMessageView[]> {
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const translated = locale !== DEFAULT_MESSAGE_LOCALE
  const [{ brand, facts }, sources, languageRows, marketing, automations] = await Promise.all([
    previewFactsOf(container),
    messagingOf(container).templateTexts(),
    translated ? messagingOf(container).templateTexts(locale) : Promise.resolve(null),
    settings.getSection("marketing") as Promise<unknown> as Promise<MarketingSettings>,
    settings.getSection("automations") as Promise<unknown> as Promise<AutomationSettings>,
  ])
  const switches = new Map(sources.map((row) => [row.template, row]))
  const words = new Map((languageRows ?? sources).map((row) => [row.template, row]))
  return withMessageLocale(locale, () =>
    EDITABLE_TEMPLATES.map((template) => {
      const spec = template.editable
      const sample = previewVars(template, facts)
      const source = switches.get(template.name) ?? null
      const row = words.get(template.name) ?? null
      const samples = tokenValues(spec, sample, brand)
      const switched = spec.required ? "required" : (spec.switchedIn ?? "here")
      return {
        name: template.name,
        kind: template.kind,
        channels: template.channels,
        group: spec.group,
        locale,
        switch: switched,
        enabled:
          switched === "required" ||
          (switched === "marketing"
            ? marketingSwitchOn(template.name, marketing, automations)
            : (source?.enabled ?? true)),
        tokens: Object.keys(spec.tokens).map((name) => {
          const value = samples[name] ?? ""
          const traits = traitsOf(name)
          const worst = traits.longest ?? ""
          return {
            name,
            sample: value,
            longest: worst.length > value.length ? worst : value,
            may_be_empty: traits.mayBeEmpty ?? false,
            free_text: traits.freeText ?? false,
          }
        }),
        fields: TEXT_FIELDS.filter((field) => spec.fields[field] !== undefined).map((field) => ({
          field,
          default: defaultText(spec, field, sample),
          text: row?.[field] ?? null,
          required_tokens: spec.mustContain?.[field] ?? [],
        })),
        body: bodyView(template.name, row),
      }
    })
  )
}

/** The one message's view; 404 for a name that is no customer message. */
export async function customerMessageView(
  container: Container,
  name: string,
  locale: MessageLocale = DEFAULT_MESSAGE_LOCALE
): Promise<CustomerMessageView> {
  const view = (await customerMessageViews(container, locale)).find((each) => each.name === name)
  if (!view) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "messaging.template_unknown")
  }
  return view
}

/**
 * The shop's words for a template at send time, in the send's language
 * (docs/24 E3, `sendTextsFrom`). A read that fails sends the platform's
 * words rather than nothing: the message matters more.
 */
export async function sendTextsOf(
  container: Container,
  name: string,
  locale: MessageLocale = DEFAULT_MESSAGE_LOCALE
): Promise<SendTexts> {
  const template = editableTemplate(name)
  if (!template) {
    return { off: false, own: {} }
  }
  try {
    const messaging = messagingOf(container)
    const [source, language] = await Promise.all([
      messaging.templateTextOf(name),
      locale === DEFAULT_MESSAGE_LOCALE ? null : messaging.templateTextOf(name, locale),
    ])
    return {
      ...sendTextsFrom(template.editable, locale, source, language),
      design: sendDesignFrom(locale, source, language),
    }
  } catch (error) {
    logger.warn({ event: "messaging.texts_unread", template: name, err: errorSummary(error) })
    return { off: false, own: {} }
  }
}

/**
 * A draft checked as a save would check it, over what is kept now in its
 * language, against that language's platform words; nothing is saved.
 */
export async function checkDraftTexts(
  container: Container,
  name: string,
  input: TextsInput,
  locale: MessageLocale = DEFAULT_MESSAGE_LOCALE
): Promise<CheckedTexts> {
  const template = editableTemplate(name)
  if (!template) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "messaging.template_unknown")
  }
  const [{ brand, facts }, row] = await Promise.all([
    previewFactsOf(container),
    messagingOf(container).templateTextOf(name, locale),
  ])
  const sample = previewVars(template, facts)
  return withMessageLocale(locale, () =>
    checkOwnTexts(template, input, checkedOf(row), sample, brand)
  )
}

export interface SaveTemplateTextsInput {
  template: string
  values: TextsInput
  actor_id: string | null
  /** The words' language (docs/24 E3); none: Turkish, which also holds the switch. */
  locale?: MessageLocale
}

interface Saved {
  template: string
  locale: MessageLocale
  before: TemplateTextRow | null
}

/** Checks and keeps the shop's words; undone, the words before come back. */
export const saveTemplateTextsStep = createStep(
  "messaging-save-template-texts",
  async (input: SaveTemplateTextsInput, { container }) => {
    const messaging = messagingOf(container)
    const locale = input.locale ?? DEFAULT_MESSAGE_LOCALE
    const before = await messaging.templateTextOf(input.template, locale)
    const checked = await checkDraftTexts(container, input.template, input.values, locale)
    // A person saved it: approved (adr/0089 §4); the Turkish row has no state of its own
    await messaging.saveTemplateText(input.template, checked, input.actor_id, locale)
    return new StepResponse<undefined, Saved>(undefined, {
      template: input.template,
      locale,
      before,
    })
  },
  async (saved, { container }) => {
    if (!saved) {
      return
    }
    const previous = checkedOf(saved.before) ?? { enabled: true, ...emptyTexts() }
    await messagingOf(container).saveTemplateText(
      saved.template,
      previous,
      saved.before?.updated_by ?? null,
      saved.locale,
      saved.before?.translation_status ?? "approved"
    )
  }
)

const emptyTexts = (): Record<TextField, null> =>
  Object.fromEntries(TEXT_FIELDS.map((field) => [field, null])) as Record<TextField, null>

/** A customer message reworded or turned on or off (adr/0036 Ek 2026-11-10), in a language (E3). */
export const saveTemplateTextsWorkflow = createWorkflow(
  "messaging-save-template-texts",
  (input: SaveTemplateTextsInput) => new WorkflowResponse(saveTemplateTextsStep(input))
)
