import type { TranslationModelSpec } from "./models"
import type { TranslationStatus } from "./status"
import { isPublishedStatus } from "./status"

/** How far a record is translated into one language (adr/0089 §3). */
export interface TranslationCompleteness {
  /** Required fields the source has, so the language must have too. */
  required: number
  /** Of those, the ones the language row has. */
  translated: number
  /** The required fields still empty in the language, in the model's order. */
  missing: string[]
  /** All required fields there and the row approved: the record exists in the language. */
  complete: boolean
}

type Fields = Readonly<Record<string, unknown>>

/** A rich text document's node (adr/0019): text lives in `text`, children in `content`. */
interface DocNode {
  type?: unknown
  text?: unknown
  content?: unknown
}

function docHasText(node: DocNode): boolean {
  if (typeof node.text === "string" && node.text.trim() !== "") {
    return true
  }
  return (
    Array.isArray(node.content) &&
    node.content.some((child) => isDocNode(child) && docHasText(child))
  )
}

const isDocNode = (value: unknown): value is DocNode =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * Whether a field holds something a reader sees: text that is not only
 * spaces; a rich text document with a non-empty text node; a list with a
 * filled item; an object with a filled value. Numbers and booleans count.
 */
export function isFilled(value: unknown): boolean {
  if (value === null || value === undefined) {
    return false
  }
  if (typeof value === "string") {
    return value.trim() !== ""
  }
  if (Array.isArray(value)) {
    return value.some(isFilled)
  }
  if (isDocNode(value)) {
    if (value.type === "doc") {
      return docHasText(value)
    }
    return Object.values(value).some(isFilled)
  }
  return true
}

/**
 * A record's completeness in one language: each required field the source
 * fills must be filled in the language row, and the row must be approved
 * (K14); with no row, nothing is translated. Optional fields never block:
 * empty ones are left out of the page, not filled from the source (K22).
 */
export function translationCompleteness(
  spec: TranslationModelSpec,
  source: Fields | null | undefined,
  translation: (Fields & { translation_status?: TranslationStatus | null }) | null | undefined
): TranslationCompleteness {
  const needed = spec.required.filter((field) => isFilled(source?.[field]))
  const missing = needed.filter((field) => !isFilled(translation?.[field]))
  return {
    required: needed.length,
    translated: needed.length - missing.length,
    missing,
    complete:
      !!translation && missing.length === 0 && isPublishedStatus(translation.translation_status),
  }
}
