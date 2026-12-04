import { createHash } from "node:crypto"
import type { AssistantLocale } from "../assistant/tools/types"
import type { ProposedAction } from "./actions/types"
import type { Choice } from "./actions/choices"
import { CHAT_CAPS } from "./blocks"
import type { Cell, CellFormat, ChartBlock, Column, Row, TableBlock } from "./blocks"

/**
 * A turn's data (adr/0093 §3, §4): what a read tool computed stays on
 * the server under a `data_ref` ("d1") for the turn; the model is shown a
 * compact view (the columns, a few rows) and names the ref when it wants
 * a table or a chart built. A column that holds a person's name is shown
 * to the model under aliases; the real names stay in `rows`, for the
 * block the server builds.
 */

export interface Dataset {
  /** A fixed name in code (`top_products`): what the data is. */
  name: string
  /** One English line for the model: what a row is. */
  about: string
  columns: Column[]
  /** The rows as the panel may be shown them. */
  rows: Row[]
  /** By column key, the alias the model sees instead of each row's value. */
  masked?: Readonly<Record<string, readonly string[]>>
  currency?: string
}

/** Rows a dataset keeps; a report's lists are far shorter. */
export const MAX_DATASET_ROWS = 500
/** Datasets a turn keeps; past this a read tool's result is refused. */
export const MAX_TURN_DATASETS = 60
/** Rows of a dataset the model is shown at most. */
export const MODEL_PREVIEW_ROWS = 30

const PERSON: Readonly<Record<AssistantLocale, string>> = { tr: "Müşteri", en: "Customer" }

/**
 * A customer's alias: the same for the same customer on every turn (made
 * from their id, which says nothing of them), so a later turn's "Müşteri
 * 3FA9" is the one the conversation spoke of. Four digits unless two
 * customers of one turn would share them (`TurnData.aliasFor`).
 */
export const aliasOf = (locale: AssistantLocale, customerId: string, digits = 4): string =>
  `${PERSON[locale]} ${createHash("sha256").update(customerId).digest("hex").slice(0, digits).toUpperCase()}`

/** The longest an alias's digits grow to tell two customers apart. */
const MAX_ALIAS_DIGITS = 12

/** An alias as it may stand in a text, in either language. */
export const ALIAS_IN_TEXT = /(?:Müşteri|Customer) [0-9A-F]{4,12}(?![0-9A-Za-z])/g

export class TurnData {
  /** The tables and charts shown this turn, in the order the model asked for them. */
  readonly blocks: (TableBlock | ChartBlock)[] = []
  /** One line per block for the model's later turns; no personal data. */
  readonly shown: string[] = []
  /** Alias → the customer's id it stands for; never a name (`names.ts` puts those in). */
  readonly customers = new Map<string, string>()
  /** The kinds of personal data read this turn (`customer`), for the audit trail. */
  readonly sensitive = new Set<string>()
  /** The follow-up questions offered under the reply, each through the gate (`followups.ts`). */
  suggestions: string[] = []
  /** Records a name fitted, more than one (adr/0093 Ek "Belirsiz adlar"): the reply offers them. */
  choices: Choice[] = []
  /** The actions proposed this turn (adr/0093 Ek 2026-12-04), kept with the reply's cards. */
  readonly actions: ProposedAction[] = []
  /** A note offered to keep (adr/0093 Ek 2026-12-06), through the note's gate; null: none. */
  noteSuggestion: string | null = null
  private readonly sets = new Map<string, Dataset>()

  /** Keeps a dataset for the turn; its ref, or null when the turn holds too many. */
  add(dataset: Dataset): string | null {
    if (this.sets.size >= MAX_TURN_DATASETS) {
      return null
    }
    const ref = `d${String(this.sets.size + 1)}`
    this.sets.set(ref, { ...dataset, rows: dataset.rows.slice(0, MAX_DATASET_ROWS) })
    return ref
  }

  /** The customer's alias this turn: longer by two digits while another customer holds it. */
  aliasFor(locale: AssistantLocale, customerId: string): string {
    for (let digits = 4; ; digits += 2) {
      const alias = aliasOf(locale, customerId, digits)
      const holder = this.customers.get(alias)
      if (holder === undefined || holder === customerId || digits >= MAX_ALIAS_DIGITS) {
        this.customers.set(alias, customerId)
        return alias
      }
    }
  }

  get(ref: string): Dataset | undefined {
    return this.sets.get(ref)
  }

  refs(): string[] {
    return [...this.sets.keys()]
  }

  charts(): number {
    return this.blocks.filter((block) => block.type === "chart").length
  }
}

type Source = Readonly<Record<string, unknown>>

export interface ColumnSpec {
  key: string
  tr: string
  en: string
  format: CellFormat
  /** The row's value when it is not its `key` field as it stands. */
  from?: (row: Source) => unknown
}

const isSource = (value: unknown): value is Source =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** A value as a cell of its format; what does not fit the format is empty. */
export function cellOf(value: unknown, format: CellFormat): Cell {
  if (value === null || value === undefined) {
    return null
  }
  if (format === "text" || format === "date") {
    if (value instanceof Date) {
      return value.toISOString()
    }
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
      return null
    }
    const text = String(value).trim()
    return text === "" ? null : Array.from(text).slice(0, CHAT_CAPS.cellText).join("")
  }
  // A Medusa amount is a decimal string in lira ("1250.00")
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : null
}

export interface DatasetSpec {
  name: string
  about: string
  columns: readonly ColumnSpec[]
  currency?: string
}

/** Rows read from a report, as a dataset in the person's language. */
export function datasetOf(
  locale: AssistantLocale,
  spec: DatasetSpec,
  rows: readonly unknown[]
): Dataset {
  return {
    name: spec.name,
    about: spec.about,
    columns: spec.columns.map((column) => ({
      key: column.key,
      label: column[locale],
      format: column.format,
    })),
    rows: rows
      .filter(isSource)
      .slice(0, MAX_DATASET_ROWS)
      .map((row) =>
        Object.fromEntries(
          spec.columns.map((column) => [
            column.key,
            cellOf(column.from ? column.from(row) : row[column.key], column.format),
          ])
        )
      ),
    ...(spec.currency === undefined ? {} : { currency: spec.currency }),
  }
}

/** A row's cell as the model sees it: the alias where the column is masked. */
function modelCell(dataset: Dataset, key: string, index: number): Cell {
  const aliases = dataset.masked?.[key]
  // A masked column never falls back to its real value
  return aliases === undefined ? (dataset.rows[index]?.[key] ?? null) : (aliases[index] ?? null)
}

export interface DatasetView {
  data_ref: string
  name: string
  about: string
  columns: { key: string; label: string; format: CellFormat }[]
  row_count: number
  /** Each row as its cells in the columns' order; the first rows only. */
  rows: Cell[][]
}

/** The dataset as the model is shown it: its columns and its first `rows` rows. */
export function datasetView(ref: string, dataset: Dataset, rows: number): DatasetView {
  return {
    data_ref: ref,
    name: dataset.name,
    about: dataset.about,
    columns: dataset.columns.map(({ key, label, format }) => ({ key, label, format })),
    row_count: dataset.rows.length,
    rows: dataset.rows
      .slice(0, rows)
      .map((_row, index) => dataset.columns.map((column) => modelCell(dataset, column.key, index))),
  }
}

const PREVIEW_STEPS = [MODEL_PREVIEW_ROWS, 20, 12, 6, 3, 0] as const

/**
 * The datasets' views within a budget of characters: as many rows of
 * each as fit, the same count for all (the model can ask for one section
 * alone to see more of it).
 */
export function fitViews(
  entries: readonly (readonly [string, Dataset])[],
  budget: number
): DatasetView[] {
  let views: DatasetView[] = []
  for (const rows of PREVIEW_STEPS) {
    views = entries.map(([ref, dataset]) => datasetView(ref, dataset, rows))
    if (JSON.stringify(views).length <= budget) {
      break
    }
  }
  return views
}
