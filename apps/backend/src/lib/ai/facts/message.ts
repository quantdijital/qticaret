import { docPlainText } from "../../content/plain"
import { storedTransactionalDesign } from "../../email-design/transactional"
import { defaultText } from "../../messaging/editable/texts"
import { isMessageLocale, withMessageLocale } from "../../messaging/locale"
import type { MessageLocale } from "../../errors/messages"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import { bodyTemplate } from "../../../workflows/messaging/template-body"
import { aiValidationError } from "../errors"
import { MESSAGE_BLOCK_FACT_LENGTH, MESSAGE_LANGUAGE_FIELD } from "../registry/message-tasks"
import type { FactsContainer, RecordFacts } from "./types"

/**
 * An order e-mail's block as its words' task reads it (docs/27 M3c): which
 * message it is and what the shop saved in that block, nothing else. Its
 * subject is the shop's own, or the platform's in the layout's language,
 * with its `{belirteç}`s as they are (never filled: no sample order, no
 * customer goes). The block's words are read from the saved layout (a
 * block not saved yet, or of another kind, has none); the panel's unsaved
 * words never reach the call. The fields read are named here.
 */

/** The record's id prefix (lib/ai/facts `AI_ENTITY_ID_PREFIX`). */
export const MESSAGE_ENTITY_PREFIX = "msgt"

/** Its id: `msgt_<language>_<block id>_<template name>`, e.g. `msgt_tr_b1a2_order.shipped`. */
export const MESSAGE_ENTITY_ID =
  /^msgt_(tr|en)_([a-z0-9]{4,16})_([a-z][a-z_]{0,39}\.[a-z][a-z_]{0,39})$/

/** The language each layout is written in, as the instruction reads it from the data block. */
const LANGUAGES: Readonly<Record<MessageLocale, string>> = {
  tr: "Türkçe",
  en: "English",
}

export interface MessageEntity {
  locale: MessageLocale
  block: string
  template: string
}

/** The id as its parts; null for an id of another shape. */
export function messageEntityOf(id: string): MessageEntity | null {
  const match = MESSAGE_ENTITY_ID.exec(id)
  const [, locale, block, template] = match ?? []
  return isMessageLocale(locale) && block && template ? { locale, block, template } : null
}

/** The id the panel asks with. */
export const messageEntityId = (entity: MessageEntity): string =>
  `${MESSAGE_ENTITY_PREFIX}_${entity.locale}_${entity.block}_${entity.template}`

const text = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? ""
  return trimmed === "" ? null : trimmed
}

/** The saved words of one heading or text block; null when it has none. */
export function blockWords(
  stored: unknown,
  parts: Parameters<typeof storedTransactionalDesign>[1],
  id: string
) {
  const block = storedTransactionalDesign(stored, parts)?.blocks.find((each) => each.id === id)
  if (block?.kind === "heading") {
    return text(block.text)
  }
  return block?.kind === "text"
    ? text(docPlainText(block.doc, MESSAGE_BLOCK_FACT_LENGTH).text)
    : null
}

/**
 * The block's facts by its id; an id of no such message, or of one whose
 * e-mail is not laid out in blocks (a security e-mail, `LOCKED_BODY_TEMPLATES`),
 * is `ai.unknown_entity`.
 */
export async function messageFacts(container: FactsContainer, id: string): Promise<RecordFacts> {
  const entity = messageEntityOf(id)
  const template = entity ? bodyTemplate(entity.template) : null
  if (!entity || !template) {
    throw aiValidationError("ai.unknown_entity")
  }
  const row = await container
    .resolve<MessagingModuleService>(MESSAGING_MODULE)
    .templateTextOf(entity.template, entity.locale)
  const spec = template.editable
  const subject =
    text(row?.subject) ??
    (spec.fields.subject === undefined
      ? null
      : text(withMessageLocale(entity.locale, () => defaultText(spec, "subject", template.sample))))
  return {
    message: subject,
    [MESSAGE_LANGUAGE_FIELD]: LANGUAGES[entity.locale],
    body: blockWords(row?.body ?? null, template.body.names, entity.block),
  }
}
