import { ValidationError } from "../errors"

/**
 * A translation row's review state (adr/0089 §4, docs/24 K14):
 * - `draft`: half done, by hand;
 * - `pending_review`: written (by the AI or for review), not yet published;
 * - `approved`: read by a person; the only state that counts and is served.
 * A source (default language) row is always `approved`.
 */
export const TRANSLATION_STATUSES = ["draft", "pending_review", "approved"] as const
export type TranslationStatus = (typeof TRANSLATION_STATUSES)[number]

/** Who writes or moves a translation: a person in the panel, or the AI. */
export type TranslationActor = "human" | "ai"

export const isTranslationStatus = (value: unknown): value is TranslationStatus =>
  typeof value === "string" && (TRANSLATION_STATUSES as readonly string[]).includes(value)

/** Whether a row in this state is published: counted complete and served. */
export const isPublishedStatus = (status: TranslationStatus | null | undefined): boolean =>
  status === "approved"

/**
 * The writer of a language row, which every write must name: no default,
 * so a path that forgets it fails instead of approving (K14). A missing
 * actor is a programming error, not a shopper's or merchant's input.
 */
export function requireActor(actor: TranslationActor | undefined): TranslationActor {
  if (actor !== "human" && actor !== "ai") {
    throw new Error("translation write without an actor (adr/0089 §4)")
  }
  return actor
}

/**
 * The state a row is left in after its text is written. The AI's text
 * always waits for a person (`pending_review`, or `draft` if asked), also
 * over an approved row; a person's save is approved unless they keep it a
 * draft or send it for review.
 */
export function statusAfterWrite(
  actor: TranslationActor,
  requested?: TranslationStatus
): TranslationStatus {
  if (actor === "ai") {
    if (requested === "approved") {
      throw new ValidationError("translation.ai_cannot_approve", { field: "translation_status" })
    }
    return requested ?? "pending_review"
  }
  return requested ?? "approved"
}

/**
 * Checks a change of state without new text: anyone may send a row back to
 * draft or for review; only a person approves (K14).
 */
export function assertTransition(
  from: TranslationStatus,
  to: TranslationStatus,
  actor: TranslationActor
): void {
  if (to === "approved" && from !== "approved" && actor !== "human") {
    throw new ValidationError("translation.ai_cannot_approve", { field: "translation_status" })
  }
}
