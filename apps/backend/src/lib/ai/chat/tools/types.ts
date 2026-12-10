import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { MAX_RANGE_DAYS, PERIODS, rangeWindow, turkishDay } from "../../../dashboard"
import type { AssistantLocale, AssistantTool, ToolContext, ToolOutput } from "../../assistant/tools"
import { fitViews } from "../datasets"
import type { Dataset, TurnData } from "../datasets"

/**
 * A tool of the chat page (adr/0093 §2, §3): the side assistant's tool
 * record, run with the shop's container and the turn's data. A read tool
 * names the panel route whose answer it gives: the person's role must be
 * allowed that route (`chatToolsFor`), so the chat never shows what the
 * panel would not.
 */

export interface ChatToolContext extends ToolContext {
  scope: MedusaContainer
  /** The turn's stored data and the blocks shown so far. */
  turn: TurnData
  /** Characters a read tool's datasets may take of its result. */
  resultBudget: number
  /** The staff member whose turn it is: who a proposed action is kept for. */
  user_id: string
  /** The shop's time zone (adr/0093 Ek "Planlı eylemler"): planned times are read in it. */
  zone: string
}

export type ChatTool<Input = unknown> = AssistantTool<Input, ChatToolContext> & {
  /** `GET` on this panel route decides who may run the tool. */
  route?: string
  /** At least one of these tenant flags must be on (a marketplace tool: any channel sold). */
  anyFlag?: readonly string[]
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A report's days as the model names them: a preset, or `from` and `to` (Turkish days). */
export const RANGE_FIELDS = {
  period: z
    .enum(PERIODS)
    .optional()
    .describe("A preset period ending now. Default 30d. Not together with from/to."),
  from: z.string().regex(DAY).optional().describe("First day, YYYY-MM-DD (Turkey time)."),
  to: z
    .string()
    .regex(DAY)
    .optional()
    .describe(
      `Last day, YYYY-MM-DD, included. At most ${String(MAX_RANGE_DAYS)} days from "from".`
    ),
}

export interface RangeInput {
  period?: (typeof PERIODS)[number] | undefined
  from?: string | undefined
  to?: string | undefined
}

export type ChatRange = { period: (typeof PERIODS)[number] } | { from: string; to: string }

/** The range asked for, or null when it is no range the reports take. */
export function rangeOfInput(input: RangeInput): ChatRange | null {
  if (input.from === undefined && input.to === undefined) {
    return { period: input.period ?? "30d" }
  }
  if (input.from === undefined || input.to === undefined || input.period !== undefined) {
    return null
  }
  return rangeWindow(input.from, input.to, new Date()) === null
    ? null
    : { from: input.from, to: input.to }
}

export const INVALID_RANGE: ToolOutput = {
  model: {
    error: "invalid_range",
    hint: `Give either period, or both from and to (YYYY-MM-DD, at most ${String(MAX_RANGE_DAYS)} days, not in the future).`,
  },
  ui: null,
  screens: [],
}

/** The days a report covered, as the reply should name them. */
export const periodOf = (period: { key?: string; from: string | Date; to: string | Date }) => ({
  ...(period.key === undefined ? {} : { key: period.key }),
  from_day: turkishDay(new Date(period.from)),
  to_day: turkishDay(new Date(new Date(period.to).getTime() - 1)),
  compared_with: "the same number of days just before",
})

/** A daily bucket as its Turkish day; an hourly one as its instant. */
export const bucketCell =
  (granularity: "hour" | "day") => (row: Readonly<Record<string, unknown>>) => {
    const at = new Date(String(row["bucket"]))
    if (Number.isNaN(at.getTime())) {
      return null
    }
    return granularity === "day" ? turkishDay(at) : at.toISOString()
  }

/**
 * A read tool's answer: the datasets kept for the turn, each under its
 * ref, and the model's view of them within the result's budget.
 * `sections` narrows the datasets to those named (more rows of each fit).
 */
export function readOutput(
  context: ChatToolContext,
  facts: Record<string, unknown>,
  datasets: readonly Dataset[],
  sections?: readonly string[]
): ToolOutput {
  const wanted =
    sections === undefined || sections.length === 0
      ? datasets
      : datasets.filter((dataset) => sections.includes(dataset.name))
  const entries: [string, Dataset][] = []
  for (const dataset of wanted) {
    const ref = context.turn.add(dataset)
    if (ref === null) {
      return { model: { error: "too_much_data_this_turn" }, ui: null, screens: [] }
    }
    entries.push([ref, dataset])
  }
  const room = Math.max(0, context.resultBudget - JSON.stringify(facts).length)
  return {
    model: {
      ...facts,
      datasets: fitViews(entries, room),
      ...(wanted.length < datasets.length
        ? {
            other_sections: datasets
              .filter((each) => !wanted.includes(each))
              .map((each) => each.name),
          }
        : {}),
    },
    ui: null,
    screens: [],
  }
}

export type Text = Readonly<Record<AssistantLocale, string>>
