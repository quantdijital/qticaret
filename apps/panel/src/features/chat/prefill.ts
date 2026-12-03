/**
 * A question handed to the chat page's composer (adr/0079 Ek 2026-12-03):
 * the side assistant's "Sohbette aç" puts the person's own question in
 * the tab's `sessionStorage`, then opens the chat; the chat page takes it
 * once into its composer, unsent: the person reads it and presses send.
 * Never in the address (a link cannot carry free text to the chat, see
 * `questions.ts`); a handed question older than a minute, longer than
 * the assistant's cap (in characters, as the server counts), or kept by
 * another staff member (a sign-in in the same tab), is dropped; signing
 * out clears it (`clearSession`). Storage may be off: then the chat
 * simply opens empty.
 */

const KEY = "qt.chat.prefill"
const FRESH_MS = 60_000
export const PREFILL_MAX = 500
/** Told on the window when a question is handed while the chat page is open already. */
export const PREFILL_EVENT = "qt:chat-prefill"

const tooLong = (text: string): boolean => Array.from(text).length > PREFILL_MAX

export function handOffQuestion(
  question: string,
  userId: string | null,
  now: number = Date.now()
): void {
  const text = question.trim()
  // Unknown whose: not kept, as the assistant's own session is not
  if (text === "" || tooLong(text) || userId === null) {
    return
  }
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ text, at: now, userId }))
  } catch {
    return
  }
  window.dispatchEvent(new Event(PREFILL_EVENT))
}

/**
 * The handed question, if one is waiting, fresh and this staff member's
 * (`userId`); it stays until `clearHandedQuestion`.
 */
export function peekHandedQuestion(userId: string | null, now: number = Date.now()): string | null {
  try {
    const raw = window.sessionStorage.getItem(KEY)
    if (raw === null || userId === null) {
      return null
    }
    const data = JSON.parse(raw) as { text?: unknown; at?: unknown; userId?: unknown }
    const fresh = typeof data.at === "number" && now - data.at >= 0 && now - data.at <= FRESH_MS
    return fresh &&
      data.userId === userId &&
      typeof data.text === "string" &&
      data.text.trim() !== "" &&
      !tooLong(data.text)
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
