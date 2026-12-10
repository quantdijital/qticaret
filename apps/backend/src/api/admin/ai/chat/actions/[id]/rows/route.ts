import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { statusNow } from "../../../../../../../lib/ai/chat/actions/block"
import { tensed } from "../../../../../../../lib/ai/chat/actions/tense"
import { columnOf } from "../../../../../../../lib/ai/chat/actions/texts"
import type { AdminGetChatActionRowsType } from "../../validators"
import { ownAction } from "../../view"

/**
 * GET /admin/ai/chat/actions/:id/rows?offset=&limit=&part= (adr/0093 Ek
 * 2026-12-04): every row of the card's table, a page at a time: the card
 * carries the first rows, this the rest ("Tümünü gör"). `part=result`:
 * the texts its run wrote, record by record (PR #701 security review O2;
 * the card carries the first five). Runs nothing.
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, AdminGetChatActionRowsType>,
  res: MedusaResponse
): Promise<void> {
  const row = await ownAction(req)
  const { offset, limit, part } = req.validatedQuery
  if (part === "result") {
    const lines = row.result?.outcome?.lines ?? []
    res.json({
      columns: [
        columnOf("record", "text", row.locale),
        columnOf("field", "text", row.locale),
        columnOf("text", "text", row.locale),
      ],
      rows: lines.slice(offset, offset + limit),
      count: lines.length,
    })
    return
  }
  const table = row.preview.table
  res.json({
    columns: table?.columns ?? [],
    // In the tense the card's state calls for ("Değişti" once it ran)
    rows: tensed(
      statusNow(row, new Date()),
      row.locale,
      "",
      (table?.rows ?? []).slice(offset, offset + limit)
    ).rows,
    count: table?.rows.length ?? 0,
    ...(table?.currency === undefined ? {} : { currency: table.currency }),
  })
}
