/**
 * The comparison table (`compare_table`, satış sitesi planı b): an
 * optional title and intro over a table whose columns are two to four
 * things compared (plans, models, packages) and whose rows, in groups,
 * are what is compared; each cell a tick, a dash, "Yakında" (never a
 * claim) or a short text. One column may be highlighted. Its head stays
 * in view while the table scrolls (`sticky_head`); on a phone the table
 * scrolls sideways, its first column kept. Sector-free. Flagged
 * (`storefront.marketing_sections`, `section-requires.ts`). One drawing,
 * no variants.
 *
 * The contract's list: a new setting goes here first, then into the
 * backend's mirror (`lib/storefront/sections/compare-table.ts`, a test
 * keeps them equal), then into the themes. The panel's Turkish names are
 * `storefront.editor.compareTable.<setting>.*`.
 *
 * Imports nothing at run time (the storefront takes it from the
 * `@qticaret/types/section-compare` subpath).
 */

/** How many columns, groups and rows, and each text's longest. */
export const COMPARE_LIMITS = {
  columns: { min: 2, max: 4 },
  groups: { min: 1, max: 8 },
  rows: { min: 1, max: 20 },
  /** Rows in the whole table, every group's together. */
  total_rows: 60,
  eyebrow: 60,
  intro: 240,
  column: 32,
  group: 48,
  label: 80,
  hint: 160,
  cell: 40,
} as const

/** What a cell says: a tick, a dash, "Yakında" or its own short text. */
export const COMPARE_CELLS = ["yes", "no", "soon", "text"] as const

export type CompareCellKind = (typeof COMPARE_CELLS)[number]

export const COMPARE_SETTINGS = {
  /** The columns' names stay at the top while the table scrolls (`on`) or scroll away (`off`). */
  sticky_head: ["on", "off"],
  /** Each row split by a hairline (`lines`) or every other row tinted (`stripes`). */
  rows_style: ["lines", "stripes"],
} as const satisfies Record<string, readonly [string, ...string[]]>

export type CompareSetting = keyof typeof COMPARE_SETTINGS
export type CompareStep<S extends CompareSetting> = (typeof COMPARE_SETTINGS)[S][number]

/** A new table's settings, and what one without them reads as. */
export const COMPARE_DEFAULTS: { readonly [S in CompareSetting]: CompareStep<S> } = {
  sticky_head: "on",
  rows_style: "lines",
}

export const COMPARE_SETTING_NAMES = Object.keys(COMPARE_SETTINGS) as CompareSetting[]

export type CompareSettings = { [S in CompareSetting]: CompareStep<S> }

/** Every setting as a reader takes it: one missing or off this build's list reads as its default. */
export function compareSettingsOf(
  section: Partial<Record<CompareSetting, unknown>>
): CompareSettings {
  const settings: Partial<Record<CompareSetting, string>> = {}
  for (const name of COMPARE_SETTING_NAMES) {
    const steps: readonly unknown[] = COMPARE_SETTINGS[name]
    settings[name] = steps.includes(section[name])
      ? (section[name] as string)
      : COMPARE_DEFAULTS[name]
  }
  return settings as CompareSettings
}

/** One column: what is compared. */
export interface StoreCompareColumn {
  name: string
  highlighted: boolean
}

/** One cell; `text` only for a `text` cell (else null). */
export interface StoreCompareCell {
  kind: CompareCellKind
  text: string | null
}

/** One row: what is compared, an optional line under it, a cell per column. */
export interface StoreCompareRow {
  label: string
  hint: string | null
  cells: StoreCompareCell[]
}

/** One group of rows under an optional name ("Satış", "Kargo"). */
export interface StoreCompareGroup {
  title: string | null
  rows: StoreCompareRow[]
}

/** The comparison table in `GET /store/storefront-layout`. */
export type StoreCompareTableSection = {
  id: string
  type: "compare_table"
  /** None: no heading (named for screen readers by the storefront). */
  title: string | null
  intro: string | null
  eyebrow?: string | null
  columns: StoreCompareColumn[]
  groups: StoreCompareGroup[]
} & Partial<CompareSettings>

/** A cell as a reader takes it: an unknown kind reads as a dash, a text cell without text too. */
export function compareCellOf(cell: Partial<StoreCompareCell> | undefined): StoreCompareCell {
  const kind: CompareCellKind =
    COMPARE_CELLS.find((each) => each === cell?.kind) ?? COMPARE_CELLS[1]
  if (kind === "text") {
    return cell?.text ? { kind, text: cell.text } : { kind: "no", text: null }
  }
  return { kind, text: null }
}
