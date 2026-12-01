import { z } from "@medusajs/framework/zod"
import { optional, shopText, text, title } from "../layout-fields"
import { bodyFields } from "./look"

/**
 * The comparison table (`compare_table`, satış sitesi planı b): two to
 * four columns compared over rows in groups, each cell a tick, a dash,
 * "Yakında" (never a claim) or a short text; one column highlighted at
 * most. One drawing, no variants. Needs `storefront.marketing_sections`
 * (`requires.ts`). Mirrors `@qticaret/types`' `COMPARE_LIMITS`,
 * `COMPARE_CELLS`, `COMPARE_SETTINGS` and `COMPARE_DEFAULTS`; a unit test
 * keeps them equal.
 */
export const COMPARE_LIMITS = {
  columns: { min: 2, max: 4 },
  groups: { min: 1, max: 8 },
  rows: { min: 1, max: 20 },
  total_rows: 60,
  eyebrow: 60,
  intro: 240,
  column: 32,
  group: 48,
  label: 80,
  hint: 160,
  cell: 40,
} as const

export const COMPARE_CELLS = ["yes", "no", "soon", "text"] as const

export const COMPARE_SETTINGS = {
  sticky_head: ["on", "off"],
  rows_style: ["lines", "stripes"],
} as const satisfies Record<string, readonly [string, ...string[]]>

type Setting = keyof typeof COMPARE_SETTINGS
type Step<S extends Setting> = (typeof COMPARE_SETTINGS)[S][number]

export const COMPARE_DEFAULTS: { readonly [S in Setting]: Step<S> } = {
  sticky_head: "on",
  rows_style: "lines",
}

const INVALID = { error: "storefront_layout.section_invalid" }

const setting = <S extends Setting>(name: S) => {
  const steps: readonly unknown[] = COMPARE_SETTINGS[name]
  return z
    .custom<Step<S>>((value) => steps.includes(value), INVALID)
    .default(COMPARE_DEFAULTS[name])
}

/** A cell: its kind, and its words only for a `text` cell. */
const cell = z
  .object({
    kind: z.custom<(typeof COMPARE_CELLS)[number]>(
      (value) => (COMPARE_CELLS as readonly unknown[]).includes(value),
      INVALID
    ),
    text: optional(text(COMPARE_LIMITS.cell)),
  })
  .strict()
  .refine((each) => (each.kind === "text") === (each.text !== null), {
    message: "storefront_layout.section_invalid",
  })

const row = z
  .object({
    label: shopText(COMPARE_LIMITS.label),
    hint: optional(shopText(COMPARE_LIMITS.hint)),
    cells: z.array(cell).min(COMPARE_LIMITS.columns.min).max(COMPARE_LIMITS.columns.max),
  })
  .strict()

const group = z
  .object({
    title: optional(text(COMPARE_LIMITS.group)),
    rows: z.array(row).min(COMPARE_LIMITS.rows.min).max(COMPARE_LIMITS.rows.max),
  })
  .strict()

export const compareTable = z
  .object({
    ...bodyFields,
    type: z.literal("compare_table"),
    title,
    intro: optional(shopText(COMPARE_LIMITS.intro)),
    eyebrow: optional(shopText(COMPARE_LIMITS.eyebrow)),
    columns: z
      .array(
        z
          .object({ name: text(COMPARE_LIMITS.column), highlighted: z.boolean().default(false) })
          .strict()
      )
      .min(COMPARE_LIMITS.columns.min)
      .max(COMPARE_LIMITS.columns.max),
    groups: z.array(group).min(COMPARE_LIMITS.groups.min).max(COMPARE_LIMITS.groups.max),
    sticky_head: setting("sticky_head"),
    rows_style: setting("rows_style"),
  })
  .strict()
  // Every row a cell per column, sixty rows at most, one column highlighted at most
  .refine(
    (table) =>
      table.groups.every((each) =>
        each.rows.every((line) => line.cells.length === table.columns.length)
      ) &&
      table.groups.reduce((sum, each) => sum + each.rows.length, 0) <= COMPARE_LIMITS.total_rows &&
      table.columns.filter((column) => column.highlighted).length <= 1,
    { message: "storefront_layout.section_invalid" }
  )

export type CompareTableSection = z.infer<typeof compareTable>
