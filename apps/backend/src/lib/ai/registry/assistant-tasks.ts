import { AI_ASSISTANT } from "../../../modules/platform-settings/features"
import { STAFF_ROLES } from "../../staff/permissions"
import type { AiTask } from "./tasks"

/**
 * The panel assistant (adr/0079): staff's words answered with the tools
 * of a closed list. Not one of `aiTasks()` (the suggestion route cannot
 * ask for it): only `POST /admin/ai/assistant/turns` runs it, under its
 * own daily group (`assistant`), each model call one credit. Every role
 * may use it while the shop's flag is on; the tools are narrowed by role.
 * Its reply is plain text through the shared gate; nothing of it is kept
 * but the usage rows, which hold no text.
 */
export const ASSISTANT_TASK: AiTask = {
  id: "assistant",
  capability: "text",
  mode: "sync",
  options: [],
  roles: STAFF_ROLES,
  credits: 1,
  gate: "plain_text",
  maxLength: 2_000,
  maxTokens: 1_000,
  flag: AI_ASSISTANT,
  keepData: false,
}

/**
 * The chat page's turn (adr/0093): the assistant's task run with the
 * read tools and a longer answer. The same id on purpose: one flag
 * (`ai.assistant`), one daily group (`assistant`), one usage name, and
 * the platform's gateway knows the turn by it (each model call one
 * credit on the shop's own key; a turn's charge on the platform's
 * credits is the gateway's). Not one of `aiTasks()` either: only
 * `POST /admin/ai/chat/turns` runs it. `keepData: true` says what it
 * differs in: its turns are kept (`ai_chat_message`: the person's words,
 * the reply's blocks), the person's own to read and delete; the usage
 * rows still hold no text.
 */
export const CHAT_TASK: AiTask = {
  ...ASSISTANT_TASK,
  maxLength: 6_000,
  maxTokens: 4_000,
  keepData: true,
}

/** A chat turn's ceilings (adr/0093 §6); the loop takes them in place of the side assistant's. */
export const CHAT_LOOP_LIMITS = {
  modelCalls: 8,
  toolRuns: 14,
  toolResultChars: 12_000,
  /** This turn's steps and the earlier messages the model is given, together. */
  contextMessages: 60,
  maxTokens: CHAT_TASK.maxTokens ?? 4_000,
} as const

/**
 * The side assistant's ceilings with the read tools (adr/0079 Ek
 * 2026-12-03): the same 4 model calls and 6 tool runs a turn (so the
 * same most credits a turn); a read tool's result up to 8,000 characters
 * (a report's totals and a few rows) and 2,000 output tokens (a model
 * that reasons before it answers needs the room; the reply itself stays
 * 2,000 characters, `ASSISTANT_TASK.maxLength`).
 */
export const ASSISTANT_DATA_LIMITS = {
  modelCalls: 4,
  toolRuns: 6,
  toolResultChars: 8_000,
  contextMessages: 12,
  maxTokens: 2_000,
} as const
