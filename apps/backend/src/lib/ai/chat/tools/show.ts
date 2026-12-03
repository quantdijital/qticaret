import { z } from "@medusajs/framework/zod"
import type { ToolOutput } from "../../assistant/tools"
import { CHAT_CAPS } from "../blocks"
import type { ChartBlock, TableBlock } from "../blocks"
import type { Dataset } from "../datasets"
import { buildChart, buildTable, shownLine } from "../present"
import type { Built } from "../present"
import { titleProblems } from "../reply"
import type { ChatTool, ChatToolContext } from "./types"

/**
 * The presentation tools (adr/0093 §3): the model names a stored dataset
 * (`data_ref`), the columns and a title; the server builds the block from
 * the data, real names and all. Nothing the model writes becomes a cell.
 * A ref or a column that is not there is answered with what is, so the
 * model can ask again; a third chart in one reply is refused, and so is
 * a chart of fewer than two points (`too_few_points`). The title
 * is the one thing the model writes into a block: it is held to the
 * reply's own gate (`titleProblems`) and refused with `invalid_title`.
 */

const REF = z
  .string()
  .regex(/^d\d{1,3}$/)
  .describe('A data_ref a read tool returned this turn, e.g. "d1".')
const COLUMN = z.string().regex(/^[a-z][a-z0-9_]{0,60}$/)
const TITLE = z.string().trim().min(1).max(CHAT_CAPS.title)
/** Fewer points than this (one pie slice, one bar) are said in words, not drawn. */
const MIN_CHART_POINTS = 2

const fail = (error: string, detail: Record<string, unknown> = {}): ToolOutput => ({
  model: { error, ...detail },
  ui: null,
  screens: [],
})

function datasetFor(context: ChatToolContext, ref: string): Dataset | ToolOutput {
  return (
    context.turn.get(ref) ??
    fail("unknown_data_ref", {
      data_refs: context.turn.refs(),
      hint: "Call a read tool first; a data_ref lives for this turn only.",
    })
  )
}

const isDataset = (value: Dataset | ToolOutput): value is Dataset => "columns" in value

/** The refusal of a title the gate turns down; null when it passes. */
function badTitle(title: string): ToolOutput | null {
  const problems = titleProblems(title)
  return problems.length === 0
    ? null
    : fail("invalid_title", {
        problems,
        hint: "Write the title in plain words: no link, markup, symbol run or contact detail.",
      })
}

function shown(
  context: ChatToolContext,
  dataset: Dataset,
  built: Built<TableBlock | ChartBlock>
): ToolOutput {
  if (!built.ok) {
    return fail(built.error, built.detail)
  }
  if (context.turn.blocks.length >= CHAT_CAPS.shown) {
    return fail("too_many_blocks", { hint: "Enough is shown; write the answer now." })
  }
  context.turn.blocks.push(built.block)
  context.turn.shown.push(shownLine(dataset, built.block))
  return {
    model: { shown: built.block.type, ...built.note, hint: "Do not repeat its rows in the text." },
    ui: null,
    screens: [],
  }
}

const TableInput = z
  .object({
    data_ref: REF,
    title: TITLE,
    columns: z
      .array(COLUMN)
      .min(1)
      .max(CHAT_CAPS.tableColumns)
      .optional()
      .describe("Column keys to show, in order. Left out: the dataset's first columns."),
    limit: z.number().int().min(1).max(CHAT_CAPS.tableRows).optional(),
  })
  .strict()

export const showTableTool: ChatTool<z.infer<typeof TableInput>> = {
  id: "show_table",
  kind: "navigate",
  description:
    "Show the person a table built from a dataset a read tool returned this turn (at most 50 rows, 8 columns). Use for a list they asked to see. The server fills the rows; you give the data_ref, a short title in the person's language and the column keys.",
  input: TableInput,
  run: (context, input) => {
    const dataset = datasetFor(context, input.data_ref)
    if (!isDataset(dataset)) {
      return dataset
    }
    const refused = badTitle(input.title)
    if (refused !== null) {
      return refused
    }
    return shown(
      context,
      dataset,
      buildTable(dataset, { title: input.title, columns: input.columns, limit: input.limit })
    )
  },
}

const ChartInput = z
  .object({
    data_ref: REF,
    chart: z
      .enum(["line", "bar", "pie"])
      .describe("line: change over time; bar: comparing categories; pie: shares of a whole."),
    title: TITLE,
    x: COLUMN.describe(
      "The column key of the axis (a date or a category); for a pie the slice name."
    ),
    series: z
      .array(COLUMN)
      .min(1)
      .max(CHAT_CAPS.chartSeries)
      .describe("Numeric column keys to draw (1–4; a pie takes exactly one)."),
  })
  .strict()

export const showChartTool: ChatTool<z.infer<typeof ChartInput>> = {
  id: "show_chart",
  kind: "navigate",
  description:
    "Show the person a chart built from a dataset a read tool returned this turn. At most 2 charts in one reply. The server draws the numbers; you give the data_ref, the kind, a short title in the person's language, the x column and the numeric series columns.",
  input: ChartInput,
  run: (context, input) => {
    const dataset = datasetFor(context, input.data_ref)
    if (!isDataset(dataset)) {
      return dataset
    }
    const refused = badTitle(input.title)
    if (refused !== null) {
      return refused
    }
    if (context.turn.charts() >= CHAT_CAPS.charts) {
      return fail("chart_limit", {
        hint: "A reply shows at most 2 charts. Use show_table or say it in words.",
      })
    }
    const built = buildChart(
      dataset,
      { chart: input.chart, title: input.title, x: input.x, series: input.series },
      context.locale
    )
    if (built.ok && built.block.rows.length < MIN_CHART_POINTS) {
      return fail("too_few_points", {
        points: built.block.rows.length,
        hint: "A chart of one value says nothing (a pie needs at least 2 slices). Say it in a sentence instead.",
      })
    }
    return shown(context, dataset, built)
  },
}
