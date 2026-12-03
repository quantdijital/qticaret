/**
 * A question handed to the chat page's composer (adr/0079 Ek 2026-12-03):
 * the side assistant's "Sohbette aç" puts the person's own question in
 * the tab's `sessionStorage`, then opens the chat; the chat page takes it
 * once into its composer, unsent: the person reads it and presses send.
 * Never in the address (a link cannot carry free text to the chat, see
 * `questions.ts`); a handed question older than a minute, or longer than
 * the assistant's cap, is dropped. Storage may be off: then the chat
 * simply opens empty.
 */

const KEY = "qt.chat.prefill"
const FRESH_MS = 60_000
export const PREFILL_MAX = 500
/** Told on the window when a question is handed while the chat page is open already. */
export const PREFILL_EVENT = "qt:chat-prefill"

export function handOffQuestion(question: string, now: number = Date.now()): void {
  const text = question.trim()
  if (text === "" || text.length > PREFILL_MAX) {
    return
  }
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ text, at: now }))
  } catch {
    return
  }
  window.dispatchEvent(new Event(PREFILL_EVENT))
}

/** The handed question, if one is waiting and fresh; it stays until `clearHandedQuestion`. */
export function peekHandedQuestion(now: number = Date.now()): string | null {
  try {
    const raw = window.sessionStorage.getItem(KEY)
    if (raw === null) {
      return null
    }
    const data = JSON.parse(raw) as { text?: unknown; at?: unknown }
    const fresh = typeof data.at === "number" && now - data.at >= 0 && now - data.at <= FRESH_MS
    return fresh &&
      typeof data.text === "string" &&
      data.text.trim() !== "" &&
      data.text.length <= PREFILL_MAX
      ? data.text
      : null
  } catch {
    return null
  }
}

export function clearHandedQuestion(): void {
  try {
    window.sessionStorage.removeItem(KEY)
  } catch {
    // Storage off: nothing was kept
  }
}
