import { errorSummary, logger } from "../../lib/logging"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { orderIssue } from "./orders-import"
import type { OrderContext } from "./orders-import"

/**
 * How often an order import is tried by itself (PR #644 review, low): each
 * attempt that comes to nothing is counted and waits longer (5 min doubling
 * to 6 h); past `MAX_IMPORT_ATTEMPTS` only a new change on the marketplace
 * tries again, and the shop is told once.
 */

export const MAX_IMPORT_ATTEMPTS = 10
/** Longer than a run may take (its budget, the lock): a claim older is a run that died. */
export const IMPORT_CLAIM_STALE_MS = 15 * 60 * 1000

export const staleClaimBefore = (now: number = Date.now()) => new Date(now - IMPORT_CLAIM_STALE_MS)

/**
 * Counts one attempt on the row (`failed`: an import that threw, the row
 * marked so; else a read that found nothing) and raises the issue when the
 * last one allowed is spent. Never throws: it runs beside another failure.
 */
export async function noteAttempt(
  context: OrderContext,
  row: { id: string; remote_order_number: string },
  failed: boolean
): Promise<void> {
  try {
    const attempts = await marketplaceOf(context.container).noteOrderAttempt(row.id, failed)
    if (attempts === MAX_IMPORT_ATTEMPTS) {
      await reportIssues(context.container, context.channel, [
        orderIssue(
          row.remote_order_number,
          "order_import_failed",
          "unknown",
          `${String(MAX_IMPORT_ATTEMPTS)} denemede açılamadı; pazaryerinde yeni bir değişiklik olunca yeniden denenir`
        ),
      ])
    }
  } catch (error) {
    // A row left `importing` is taken again once its claim is stale
    logger.warn({
      event: "marketplaces.order_attempt_note_failed",
      channel: context.channel,
      err: errorSummary(error),
    })
  }
}
