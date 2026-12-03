import { z } from "@medusajs/framework/zod"
import type { AssistantTool } from "./tools/types"

/**
 * "Sohbette aç" under a side assistant's answer (adr/0079 Ek 2026-12-03):
 * when the answer would need a table, a chart, a long list or customers'
 * names, the model says so in a sentence and calls `offer_chat`. The
 * button carries the person's own question, as the server has it (their
 * message with personal data patterns taken out), never the model's
 * words: the chat page puts it in its composer and the person sends it.
 * A closing tool: called beside the answer's words, it costs no model
 * call more.
 */

export const OFFER_CHAT_TOOL = "offer_chat"
/** The question the button carries, at most; the chat's composer takes 4,000. */
export const OPEN_IN_CHAT_MAX_CHARS = 500

export interface OpenInChat {
  question: string
}

/**
 * The action under the reply, or none: only when the model offered the
 * chat, the reply passed the gate and there is a question to carry.
 */
export function openInChatOf(input: {
  offered: boolean
  replyPassed: boolean
  question: string
}): OpenInChat | null {
  if (!input.offered || !input.replyPassed) {
    return null
  }
  const question = Array.from(input.question.trim()).slice(0, OPEN_IN_CHAT_MAX_CHARS).join("")
  return question === "" ? null : { question }
}

const OfferChatInput = z
  .object({
    reason: z
      .enum(["table", "chart", "long_list", "names"])
      .describe("Why the chat page answers this better."),
  })
  .strict()

export const offerChatTool: AssistantTool<z.infer<typeof OfferChatInput>> = {
  id: OFFER_CHAT_TOOL,
  kind: "navigate",
  final: true,
  description:
    "Offer a button under your answer that opens the full chat page with the person's question, where tables, charts and customers' names are shown. Call it in the same response as your short answer when a table, a chart, a list longer than five items or customers' names would answer the question better.",
  input: OfferChatInput,
  run: () => ({
    model: {
      offered: true,
      hint: "Shown as a button under the answer. If the answer is not written yet, write it now without calling this again.",
    },
    ui: null,
    screens: [],
  }),
}
