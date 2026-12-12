import type { ChartBlock, Column, Row, TableBlock } from "../../api/types"
import { cellNumber, isNumeric } from "../format"

/*
 * Richer shapes read from the blocks the server already sends (no new
 * fields): a time series gives its totals as tiles with a sparkline, a
 * list of named things with a number reads as a ranked list with bars,
 * a single row as tiles. Every number is the block's own, only summed.
 */

/** The server's comparison series: `previous_sales` is `sales` of the period before. */
const PREVIOUS = "previous_"

export interface Kpi {
  column: Column
  /** The sum of the period (an average for a percentage). */
  value: number
  /** The change against the period before, in percent; null without one (or from 0). */
  change: number | null
  /** The points over time, for the sparkline. */
  points: number[]
}

const total = (rows: readonly Row[], column: Column): { value: number; points: number[] } => {
  const points = rows.map((row) => cellNumber(row[column.key] ?? null) ?? 0)
  const sum = points.reduce((all, each) => all + each, 0)
  return {
    value: column.format === "percent" && points.length > 0 ? sum / points.length : sum,
    points,
  }
}

/** The tiles a line over time leads with: one per series (three at most), the comparison folded in. */
export function kpisOf(block: ChartBlock): Kpi[] {
  if (block.chart !== "line" || block.rows.length < 2) {
    return []
  }
  const previous = new Map(
    block.series
      .filter((column) => column.key.startsWith(PREVIOUS))
      .map((column) => [column.key.slice(PREVIOUS.length), column])
  )
  return block.series
    .filter((column) => !column.key.startsWith(PREVIOUS))
    .slice(0, 3)
    .map((column) => {
      const now = total(block.rows, column)
      const before = previous.get(column.key)
      const then = before ? total(block.rows, before).value : null
      return {
        column,
        value: now.value,
        change: then === null || then === 0 ? null : ((now.value - then) / Math.abs(then)) * 100,
        points: now.points,
      }
    })
}

/** Columns whose words are a state ("Kargolandı"): drawn as a pill. */
const STATE_KEYS = new Set(["stage", "status", "state"])

export interface Ranked {
  name: Column
  /** The bar's column: the first sum of money, else the first count. */
  value: Column
  /** The other numbers, quietly under each name. */
  others: Column[]
  /** A state column, as a pill at the row's end. */
  state: Column | null
}

/** Rows a ranked list draws; a longer table stays a table. */
export const RANKED_MAX = 20

/**
 * A table of named things and their numbers (top products, categories,
 * payment methods) as a ranked list; null for any other table (dates
 * first, a single row, no number, too many rows).
 */
export function rankedOf(block: TableBlock): Ranked | null {
  const [name] = block.columns
  if (name?.format !== "text" || block.rows.length < 2 || block.rows.length > RANKED_MAX) {
    return null
  }
  const numbers = block.columns.filter((column) => isNumeric(column.format))
  const value =
    numbers.find((column) => column.format === "money") ??
    numbers.find((column) => column.format === "number")
  if (value === undefined) {
    return null
  }
  return {
    name,
    value,
    others: numbers.filter((column) => column !== value).slice(0, 2),
    state:
      block.columns.find((column) => column.format === "text" && STATE_KEYS.has(column.key)) ??
      null,
  }
}

/**
 * A single row of two to six numbers and at most one word (its period):
 * tiles, not a one-line table. A row of a named record with its dates
 * stays a table.
 */
export function tilesOf(block: TableBlock): Column[] | null {
  if (block.rows.length !== 1) {
    return null
  }
  const numbers = block.columns.filter((column) => isNumeric(column.format))
  const words = block.columns.length - numbers.length
  return numbers.length >= 2 && numbers.length <= 6 && words <= 1 ? numbers : null
}
