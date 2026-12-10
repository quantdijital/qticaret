import type { Block, Column, Row } from "../api/types"
import { formatCell } from "./format"

/**
 * A reply as plain text for the clipboard: its words as written, a table
 * (and a chart's rows) as its title and tab-separated lines with the
 * cells formatted as on the page. Screen links are left out.
 */

const rowsText = (
  title: string,
  columns: readonly Column[],
  rows: readonly Row[],
  currency: string | undefined
): string =>
  [
    ...(title === "" ? [] : [title]),
    columns.map((column) => column.label).join("\t"),
    ...rows.map((row) =>
      columns
        .map((column) => formatCell(row[column.key] ?? null, column.format, currency))
        .join("\t")
    ),
  ].join("\n")

export function plainText(blocks: readonly Block[]): string {
  return blocks
    .flatMap((block): string[] => {
      if (block.type === "text") {
        return [block.text.trim()]
      }
      if (block.type === "table") {
        return [rowsText(block.title, block.columns, block.rows, block.currency)]
      }
      if (block.type === "chart") {
        return [rowsText(block.title, [block.x, ...block.series], block.rows, block.currency)]
      }
      if (block.type === "action") {
        return [[block.title, block.summary].filter((each) => each !== "").join("\n")]
      }
      return []
    })
    .join("\n\n")
}
