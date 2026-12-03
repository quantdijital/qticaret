import type { CellFormat, Column, Row } from "./types"

/**
 * The small readers every chat body goes through (`read.ts`,
 * `read-action.ts`): anything not of the shape agreed reads as empty.
 */

export type Bag = Record<string, unknown>

const FORMATS = new Set<CellFormat>(["text", "number", "money", "percent", "date"])
const CURRENCY = /^[A-Za-z]{3}$/
/** Our own map's keys only, as the side assistant keeps them. */
export const SCREEN_KEY = /^[A-Za-z0-9._-]{1,100}$/
const MAX_ROWS = 100
const MAX_COLUMNS = 8

export const bagOf = (value: unknown): Bag | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Bag) : null

export const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

export const textOf = (value: unknown): string => (typeof value === "string" ? value : "")

/** A whole number of zero or more; anything else is zero. */
export const countOf = (value: unknown): number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0

export function columnOf(value: unknown): Column | null {
  const column = bagOf(value)
  const key = column?.["key"]
  if (typeof key !== "string" || key === "") {
    return null
  }
  const format = column?.["format"]
  return {
    key,
    label: textOf(column?.["label"]) || key,
    format: FORMATS.has(format as CellFormat) ? (format as CellFormat) : "text",
  }
}

export const columnsOf = (value: unknown): Column[] =>
  listOf(value)
    .flatMap((each) => columnOf(each) ?? [])
    .slice(0, MAX_COLUMNS)

export function rowsOf(value: unknown): Row[] {
  return listOf(value)
    .slice(0, MAX_ROWS)
    .flatMap((each): Row[] => {
      const row = bagOf(each)
      if (!row) {
        return []
      }
      return [
        Object.fromEntries(
          Object.entries(row).map(([key, cell]) => [
            key,
            typeof cell === "string" || (typeof cell === "number" && Number.isFinite(cell))
              ? cell
              : null,
          ])
        ),
      ]
    })
}

export const currencyOf = (value: unknown): { currency?: string } =>
  typeof value === "string" && CURRENCY.test(value) ? { currency: value.toUpperCase() } : {}
