import type { AssistantLocale } from "../../assistant/tools/types"
import type { Cell } from "../blocks"
import type { ActionStatus } from "./types"

/**
 * A card's words in the tense its state calls for (adr/0093 Ek
 * "Planlı eylemler", browser walk 2026-12-03): the summary and the row
 * states are written at proposal time ("5 ürün değişecek"); once the
 * change ran they read in the past ("5 ürün değişti"). A closed list of
 * our own endings, so rows kept before this read the same way.
 */

/** The states whose change has been made (it may since have been taken back). */
const RAN: ReadonlySet<ActionStatus> = new Set(["done", "undoing", "undone"])

export const hasRun = (status: ActionStatus): boolean => RAN.has(status)

const SUMMARY_PAST: Readonly<Record<AssistantLocale, readonly (readonly [string, string])[]>> = {
  tr: [
    [" değişecek.", " değişti."],
    [" oluşturulacak.", " oluşturuldu."],
    [" eklenecek.", " eklendi."],
  ],
  en: [
    [" will change.", " changed."],
    [" will be created ", " was created "],
    [" will be added ", " was added "],
  ],
}

/** The summary as it reads once the change ran. */
export const pastSummary = (summary: string, locale: AssistantLocale): string =>
  SUMMARY_PAST[locale].reduce((text, [ahead, past]) => text.replaceAll(ahead, past), summary)

const STATE_PAST: Readonly<Record<AssistantLocale, Readonly<Record<string, string>>>> = {
  tr: { Değişecek: "Değişti", Atlanacak: "Atlandı" },
  en: { "Will change": "Changed" },
}

type Row = Record<string, Cell>

/** The rows with each one's state cell in the past. */
export function pastRows(rows: readonly Row[], locale: AssistantLocale): Row[] {
  const words = STATE_PAST[locale]
  return rows.map((row) => {
    const state = row["state"]
    const past = typeof state === "string" && Object.hasOwn(words, state) ? words[state] : undefined
    return past === undefined ? row : { ...row, state: past }
  })
}

/** The summary and rows a card in this state shows. */
export function tensed(
  status: ActionStatus,
  locale: AssistantLocale,
  summary: string,
  rows: readonly Row[]
): { summary: string; rows: Row[] } {
  return hasRun(status)
    ? { summary: pastSummary(summary, locale), rows: pastRows(rows, locale) }
    : { summary, rows: [...rows] }
}
