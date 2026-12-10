import { z } from "@medusajs/framework/zod"
import { hasUnbrokenRun, suggestionProblems } from "../../gate"
import { CHAT_TASK } from "../../registry/assistant-tasks"
import { CHAT_CAPS } from "../blocks"
import type { TurnData } from "../datasets"
import { chatText } from "../reply"
import type { ChatTool } from "./types"

/**
 * The follow-up questions under a reply (adr/0093 Ek 2026-12-03): up to
 * three short questions the person may send with a click. The model's
 * words, so each one is held to the reply's own rules: one plain line of
 * at most 80 characters, nothing the cleaning would take out (a tag, an
 * address, a contact detail's pattern, a mark), nothing the shared gate
 * refuses, and no customer's alias (the person would read it in place of
 * a name). One that fails is dropped without a word; the last call of a
 * turn is the one kept. A closing tool: called beside the answer's
 * words, it costs no model call more. Neither a table nor a chart.
 */

/** The question as it is offered; null when it is not one to offer. */
export function followupOf(raw: string, turn: TurnData): string | null {
  const question = raw.replace(/\s+/g, " ").trim()
  if (question === "" || Array.from(question).length > CHAT_CAPS.suggestionChars) {
    return null
  }
  if (hasUnbrokenRun(question) || /[*_`[\]<>|#]/.test(question)) {
    return null
  }
  if (chatText(question, CHAT_CAPS.suggestionChars) !== question) {
    return null
  }
  if (suggestionProblems(CHAT_TASK, question).length > 0) {
    return null
  }
  const lower = question.toLocaleLowerCase("tr")
  for (const alias of turn.customers.keys()) {
    if (lower.includes(alias.toLocaleLowerCase("tr"))) {
      return null
    }
  }
  return question
}

/** The questions that pass, repeats left out, at most three. */
export function followupsOf(questions: readonly string[], turn: TurnData): string[] {
  const kept: string[] = []
  const seen = new Set<string>()
  for (const raw of questions) {
    const question = followupOf(raw, turn)
    const key = question?.toLocaleLowerCase("tr")
    if (question === null || key === undefined || seen.has(key)) {
      continue
    }
    seen.add(key)
    kept.push(question)
    if (kept.length >= CHAT_CAPS.suggestions) {
      break
    }
  }
  return kept
}

const FollowupsInput = z
  .object({
    questions: z
      .array(z.string().max(300))
      .min(1)
      .max(CHAT_CAPS.suggestions)
      .describe(
        `1–${String(CHAT_CAPS.suggestions)} short questions (at most ${String(CHAT_CAPS.suggestionChars)} characters each), written as the person would ask them.`
      ),
  })
  .strict()

export const suggestFollowupsTool: ChatTool<z.infer<typeof FollowupsInput>> = {
  id: "suggest_followups",
  kind: "navigate",
  final: true,
  description:
    "Offer the person up to 3 follow-up questions as buttons under your answer. Call it in the same response as your final answer text, only when a natural next question exists, about the shop data you can read. Write them in the person's language, plain words, no names.",
  input: FollowupsInput,
  run: (context, input) => {
    context.turn.suggestions = followupsOf(input.questions, context.turn)
    return {
      model: {
        offered: context.turn.suggestions.length,
        hint: "Shown as buttons under the answer: do not list them in the text. If the answer is not written yet, write it now without calling this again.",
      },
      ui: null,
      screens: [],
    }
  },
}
