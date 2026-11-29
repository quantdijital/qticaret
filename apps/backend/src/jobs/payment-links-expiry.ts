import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../lib/logging"
import { isLockBusy } from "../workflows/pricing/price-history"
import { sweepPaymentLinks } from "../workflows/payment-links/retention"
import { settlePaymentLinks } from "../workflows/payment-links/settle"

/** The hour's run, one at a time across processes; a run finding it held leaves the hour. */
export const PAYMENT_LINKS_SWEEP_LOCK = "payment-links-expiry"

async function sweep(container: MedusaContainer): Promise<void> {
  // A failed settle never keeps the hour's expiry and KVKK removal from running
  const settled = await settlePaymentLinks(container).catch((error: unknown) => {
    logger.error({ event: "payment_links.settle_run_failed", err: errorSummary(error) })
    return 0
  })
  const { expired, purged } = await sweepPaymentLinks(container)
  if (settled > 0 || expired > 0 || purged > 0) {
    logger.info({ event: "payment_links.swept", settled, expired, purged })
  }
}

/**
 * Payment links past their end closed with their code, and the personal
 * data of links closed thirty days ago removed (adr/0051 §12,
 * docs/kvkk-envanter.md). Every hour; the link page and the checkout check
 * the end themselves, so a late run opens nothing. First, what the paid
 * mark left undone (its event is not tried again): a link whose cart
 * became an order is paid, not expired. Under its lock: a run already
 * going (another process, or a test settling links itself) is left alone.
 */
export default async function paymentLinksExpiry(container: MedusaContainer) {
  try {
    await container
      .resolve(Modules.LOCKING)
      .execute(PAYMENT_LINKS_SWEEP_LOCK, () => sweep(container), { timeout: 1 })
  } catch (error) {
    if (isLockBusy(error)) {
      return
    }
    throw error
  }
}

export const config = {
  name: "payment-links-expiry",
  schedule: "17 * * * *",
}
