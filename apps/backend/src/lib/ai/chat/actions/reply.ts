import type { PanelScreen } from "../../assistant/screens"
import type { AssistantLocale } from "../../assistant/tools/types"
import type { Block } from "../blocks"
import type { TurnData } from "../datasets"
import { MAX_CONTEXT_CHARS } from "../reply"
import type { ChatReply } from "../reply"
import { actionBlockOf } from "./block"
import type { ActionRow } from "./block"
import { ACTION_TITLES } from "./texts"
import type { ProposedAction } from "./types"

/**
 * A reply with the turn's action cards (adr/0093 Ek 2026-12-04). A card
 * goes in only with a reply the gate passed: a reply replaced by the
 * fixed sentence proposes nothing. Cards stand before the screens'
 * links. A reply that is only a card gets a fixed line above it, never
 * one the server makes up. The model's later turns are told each card by
 * a fixed line: its title and summary, and that it waits for approval.
 */

const ONLY_CARD: Readonly<Record<AssistantLocale, string>> = {
  tr: "Hazırladığım işlemi aşağıda onayınıza sundum.",
  en: "I have prepared the change below for your approval.",
}

/** The proposal as a stored row would show it, before it is stored. */
export const proposedRow = (action: ProposedAction, userId: string, now: Date): ActionRow => ({
  id: action.id,
  user_id: userId,
  conversation_id: "",
  message_id: "",
  kind: action.kind,
  locale: action.locale,
  payload: action.payload,
  preview: action.preview,
  status: "proposed",
  result: null,
  error_code: null,
  expires_at: action.expires_at,
  undo_until: null,
  run_at: action.run_at,
  revert_at: action.revert_at,
  ran_at: null,
  reminded_at: null,
  approved_at: null,
  created_at: now,
  updated_at: now,
})

const planOf = (action: Pick<ProposedAction, "run_at" | "revert_at">): string =>
  [
    action.run_at === null
      ? ""
      : ` runs at ${new Date(action.run_at).toISOString()} once approved;`,
    action.revert_at === null ? "" : ` put back at ${new Date(action.revert_at).toISOString()};`,
  ].join("")

export const actionContextLine = (
  action: Pick<ProposedAction, "kind" | "locale" | "preview" | "run_at" | "revert_at">
) =>
  `[${ACTION_TITLES[action.kind].en} proposed, waiting for the person's approval:${planOf(action)} ${action.preview.summary}]`

export function withActions(
  reply: ChatReply,
  turn: TurnData,
  screens: readonly PanelScreen[],
  locale: AssistantLocale,
  userId: string,
  now: Date
): { reply: ChatReply; actions: ProposedAction[] } {
  if (turn.actions.length === 0) {
    return { reply, actions: [] }
  }
  const onlyCard =
    reply.problems.length === 1 && reply.problems[0] === "empty" && turn.blocks.length === 0
  if (reply.problems.length > 0 && !onlyCard) {
    return { reply, actions: [] }
  }
  const cards: Block[] = turn.actions.map((action) =>
    actionBlockOf(proposedRow(action, userId, now), screens, now)
  )
  const base: Block[] = onlyCard ? [{ type: "text", text: ONLY_CARD[locale] }] : reply.blocks
  const links = base.filter((block) => block.type === "screens")
  const blocks = [...base.filter((block) => block.type !== "screens"), ...cards, ...links]
  const text = [
    onlyCard ? ONLY_CARD[locale] : reply.context.text,
    ...turn.actions.map(actionContextLine),
  ]
    .filter((part) => part !== "")
    .join("\n")
  return {
    reply: {
      blocks,
      context: { ...reply.context, text: Array.from(text).slice(0, MAX_CONTEXT_CHARS).join("") },
      problems: [],
    },
    actions: [...turn.actions],
  }
}
