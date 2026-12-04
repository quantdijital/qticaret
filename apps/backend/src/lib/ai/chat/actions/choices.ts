import type { AssistantLocale } from "../../assistant/tools/types"
import { suggestionProblems } from "../../gate"
import { CHAT_TASK } from "../../registry/assistant-tasks"

/**
 * A name that fits more than one record (adr/0093 Ek "Belirsiz adlar"):
 * a category and a collection both called "Çakı", two categories of that
 * name, two products with one title. The server never picks: the model is
 * told `ambiguous` with the candidates and asks; the person is offered
 * them as buttons under the reply (the follow-up questions' place), each
 * sending its own line, and the model's later turn reads which id each
 * line stands for from a server note.
 */

export type ChoiceType =
  | "category"
  | "collection"
  | "tag"
  | "brand"
  | "product"
  // adr/0093 Ek 2026-12-06: a page or post, a menu or its link, a saved audience
  | "page"
  | "post"
  | "menu"
  | "menu_item"
  | "segment"
  | "customer_group"

export interface Choice {
  type: ChoiceType
  id: string
  name: string
  /** What tells it apart: its product count, the category above it, a SKU, its status. */
  detail: string
}

/** Choices offered under one reply at most. */
export const MAX_CHOICES = 6

const TYPE_WORDS: Readonly<Record<ChoiceType, Readonly<Record<AssistantLocale, string>>>> = {
  category: { tr: "Kategori", en: "Category" },
  collection: { tr: "Koleksiyon", en: "Collection" },
  tag: { tr: "Etiket", en: "Tag" },
  brand: { tr: "Marka", en: "Brand" },
  product: { tr: "Ürün", en: "Product" },
  page: { tr: "Sayfa", en: "Page" },
  post: { tr: "Blog yazısı", en: "Blog post" },
  menu: { tr: "Menü", en: "Menu" },
  menu_item: { tr: "Menü bağlantısı", en: "Menu link" },
  segment: { tr: "Segment", en: "Segment" },
  customer_group: { tr: "Müşteri grubu", en: "Customer group" },
}

export const typeWord = (type: ChoiceType, locale: AssistantLocale): string =>
  TYPE_WORDS[type][locale]

/** The button's line, the one it sends: "Kategori: Çakı · 42 ürün · Bıçaklar altında". */
export const choiceLabel = (choice: Choice, locale: AssistantLocale): string =>
  [`${typeWord(choice.type, locale)}: ${choice.name}`, choice.detail]
    .filter((part) => part !== "")
    .join(" · ")
    .replace(/\s+/g, " ")
    .slice(0, 120)

/** What the model reads of a candidate: its type, id, name and what tells it apart. */
export const choiceForModel = (choice: Choice) => ({
  type: choice.type,
  id: choice.id,
  name: choice.name,
  detail: choice.detail,
})

/** The turn's choices, kept for the reply (`TurnData.choices`); the last refusal's win. */
export function offerChoices(turn: { choices: Choice[] }, choices: readonly Choice[]): void {
  if (choices.length > 1) {
    turn.choices = choices.slice(0, MAX_CHOICES)
  }
}

/**
 * The note the model's later turns read: which line stands for which id.
 * No parentheses inside (the server-note reader stops at one).
 */
export function choicesLine(choices: readonly Choice[], locale: AssistantLocale): string {
  const parts = choices.map(
    (choice) => `${choiceLabel(choice, locale).replace(/[()[\]]/g, "")} = ${choice.id}`
  )
  return `[choices offered: ${parts.join(" | ")}]`
}

/**
 * The reply's buttons and kept text with the turn's choices: the choices
 * in the follow-up questions' place, the note after the text. A button is
 * sent as the person's own line, and a label carries a record's name as
 * stored: each passes the follow-up questions' gate, one that does not is
 * dropped (PR #697 review D4). Fewer than two left, or none offered: as
 * they were.
 */
export function withChoices<Context extends { text: string }>(
  context: Context,
  turn: { choices: readonly Choice[]; suggestions: string[] },
  locale: AssistantLocale
): { context: Context; suggestions: string[] } {
  const choices = turn.choices.filter(
    (choice) => suggestionProblems(CHAT_TASK, choiceLabel(choice, locale)).length === 0
  )
  if (choices.length < 2) {
    return { context, suggestions: turn.suggestions }
  }
  return {
    context: {
      ...context,
      text: [context.text, choicesLine(choices, locale)].filter((part) => part !== "").join("\n"),
    },
    suggestions: choices.map((choice) => choiceLabel(choice, locale)),
  }
}
