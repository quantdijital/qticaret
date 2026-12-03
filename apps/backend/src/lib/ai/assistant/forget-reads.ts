import type { StoredMessage } from "./conversation"

/**
 * This turn's steps as the side assistant keeps them in its Redis
 * conversation (adr/0079 Ek 2026-12-03), before the gated reply is
 * added. The model's own words go (the reply replaces them: kept as the
 * person saw it); a read tool's result is replaced by a short note (the
 * shop's data is not kept, a later turn reads it again; the call stays
 * answered, as services require). Kept as the model gave them: the
 * person's message, the tool calls (names and arguments) and the screen
 * tools' results, which hold screen keys only.
 */

export const FORGOTTEN_READ = JSON.stringify({
  untrusted: true,
  data: { note: "Result not kept. Call the tool again if you need the data." },
})

export function forgetReadResults(
  added: readonly StoredMessage[],
  readTools: ReadonlySet<string>
): StoredMessage[] {
  const last = added[added.length - 1]
  const plainAnswer = last?.role === "assistant" && (last.toolCalls?.length ?? 0) === 0
  const steps = plainAnswer ? added.slice(0, -1) : [...added]
  // Words beside a closing tool are the answer too: the reply after them keeps them once
  const closing = plainAnswer ? -1 : steps.findLastIndex((message) => message.role === "assistant")
  const reads = new Set<string>()
  return steps.map((message, index) => {
    if (message.role === "assistant") {
      for (const call of message.toolCalls ?? []) {
        if (readTools.has(call.name)) {
          reads.add(call.id)
        }
      }
      return index === closing ? { ...message, content: null } : message
    }
    if (message.role === "tool" && reads.has(message.toolCallId)) {
      return { ...message, content: FORGOTTEN_READ }
    }
    return message
  })
}
