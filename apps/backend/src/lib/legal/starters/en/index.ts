import type { Block, ContentDoc } from "../../../content"
import type { LegalKind } from "../../tokens"
import { distanceSalesEn } from "./distance-sales"
import { preInformationEn } from "./pre-information"

/**
 * The starters a language has (docs/24 E1): English for the two order
 * contracts, the texts a sale abroad needs first. DRAFTS for the shop's
 * lawyer to check (each opens with a note saying so, removed on approval);
 * a kind without one is written by the shop.
 */
const STARTERS: Readonly<
  Record<string, Partial<Record<LegalKind, { title: string; content: Block[] }>>>
> = {
  en: { pre_information: preInformationEn, distance_sales: distanceSalesEn },
}

/** A kind's starter in a language; null when the platform has none. */
export function translationStarterOf(
  kind: LegalKind,
  locale: string
): { title: string; body: ContentDoc } | null {
  const starter = Object.hasOwn(STARTERS, locale) ? STARTERS[locale]?.[kind] : undefined
  return starter ? { title: starter.title, body: { type: "doc", content: starter.content } } : null
}

export { NOTE_MARK_EN } from "../blocks"
