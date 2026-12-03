/**
 * A name that fitted more than one record (adr/0093 Ek "Belirsiz adlar"):
 * the server offers the records in the follow-up questions' place, one
 * line each, "Kategori: Çakı · 42 ürün · Bıçaklar altında"
 * (backend `actions/choices.ts` `choiceLabel`). Tapping one sends that
 * line; the server knows which record it stands for. The panel only
 * reads the line apart to show its type, name and what tells it apart.
 */

export type ChoiceType = "category" | "collection" | "tag" | "brand" | "product"

export interface ChoiceLine {
  type: ChoiceType
  name: string
  detail: string
}

// The server's type words, in both of its languages
const TYPE_WORDS: Readonly<Record<string, ChoiceType>> = {
  Kategori: "category",
  Koleksiyon: "collection",
  Etiket: "tag",
  Marka: "brand",
  Ürün: "product",
  Category: "category",
  Collection: "collection",
  Tag: "tag",
  Brand: "brand",
  Product: "product",
}

const LINE =
  /^(Kategori|Koleksiyon|Etiket|Marka|Ürün|Category|Collection|Tag|Brand|Product): (.+)$/u

/** A choice line read apart; null for a follow-up question. */
export function choiceOf(line: string): ChoiceLine | null {
  const match = LINE.exec(line)
  const word = match?.[1]
  const rest = match?.[2]
  const type = word === undefined ? undefined : TYPE_WORDS[word]
  if (type === undefined || rest === undefined) {
    return null
  }
  const [name = "", ...details] = rest.split(" · ")
  return name.trim() === "" ? null : { type, name: name.trim(), detail: details.join(" · ") }
}

/** The lines are the records a name fitted (two or more, each a choice line). */
export const areChoices = (lines: readonly string[]): boolean =>
  lines.length > 1 && lines.every((line) => choiceOf(line) !== null)
