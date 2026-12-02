import type { RemoteId } from "./types"

/**
 * Marketplace customer questions (docs/entegrasyonlar/entegrator-
 * ozellikleri.md §7.1 "Soru-cevap"): read every fifteen minutes, answered
 * from the panel or the marketplace's own, never shown on the storefront
 * (the asker is the marketplace's user and gave us no consent). The name
 * comes masked and is stored masked; the text may hold personal data
 * (docs/kvkk-envanter.md: kept a year after it was asked, erasable by
 * hand).
 */

/** The answer's length as Trendyol takes it (`answerQuestion`: 10–2000 characters; F16). */
export const ANSWER_MIN = 10
export const ANSWER_MAX = 2000

/** How long an answer may sit "sending" before the poll decides it (the call's outcome unknown). */
export const ANSWER_SENDING_MS = 10 * 60 * 1000

/** A question row is dropped this long after it was asked (KVKK retention). */
export const QUESTION_RETENTION_DAYS = 365

/** Our words for a question's state; the marketplace's own stays in `remote_status`. */
export const QUESTION_STATUSES = [
  "waiting",
  "pending_approval",
  "answered",
  "rejected",
  "reported",
  "unknown",
] as const
export type QuestionStatus = (typeof QUESTION_STATUSES)[number]

export interface RemoteQuestion {
  remoteId: RemoteId
  text: string
  askedAt: Date
  status: QuestionStatus
  remoteStatus: string
  productMainId: string | null
  productName: string | null
  webUrl: string | null
  /** Already masked ("A*** Y***"); null when the asker hid it. */
  userName: string | null
  public: boolean
  answerText: string | null
  answeredAt: Date | null
  /** When the marketplace last changed it (the read's order); null when it does not say. */
  changedAt?: Date | null
  /** Why the marketplace refused our answer, as it said it. */
  rejectReason: string | null
}

/** "Ayşe Yılmaz" → "A*** Y***": a name is never kept whole, whatever the marketplace sent. */
export function maskName(name: string | null | undefined): string | null {
  const words = (name ?? "")
    .split(/\s+/u)
    .map((word) => word.trim())
    .filter((word) => word.length > 0)
  if (words.length === 0) {
    return null
  }
  return words
    .slice(0, 4)
    .map((word) => `${Array.from(word)[0] ?? ""}***`)
    .join(" ")
}

const EMAIL = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[A-Za-z]{2,}/u
const URL_LIKE = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|tr|shop|store|io)\b/iu
const PHONE = /\+?\d(?:[\s().-]?\d){9,}/u

export type ContactWarning = "phone" | "email" | "url"

/**
 * An answer that sends the buyer elsewhere (a phone, an e-mail, a link):
 * marketplaces forbid it (D, F16). A warning before sending, not a refusal.
 */
export function contactWarnings(text: string): ContactWarning[] {
  const found: ContactWarning[] = []
  if (PHONE.test(text)) {
    found.push("phone")
  }
  if (EMAIL.test(text)) {
    found.push("email")
  }
  if (URL_LIKE.test(text.replace(EMAIL, ""))) {
    found.push("url")
  }
  return found
}

/** The answer's length check, on the trimmed text. */
export function answerLengthOk(text: string): boolean {
  const length = Array.from(text.trim()).length
  return length >= ANSWER_MIN && length <= ANSWER_MAX
}
