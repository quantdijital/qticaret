import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { stripBuyerData } from "../../lib/marketplaces/buyer-redact"
import {
  PUSH_ATTEMPTS_TO_TELL,
  nextPushStep,
  pushRetryAfter,
} from "../../lib/marketplaces/fulfillment"
import { invoiceDocDue } from "../../lib/marketplaces/invoice"
import { pushAbilityOf } from "../../lib/marketplaces/registry"
import { issueOf } from "../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { noteCallFailed, noteCallWorked } from "./core"
import { sendMarketplaceInvoiceWorkflow } from "./fulfillment-invoice"
import { storeMarketplaceLabelWorkflow } from "./fulfillment-label"
import { pushMarketplacePackageWorkflow } from "./fulfillment-push"
import { PACKAGE_FIELDS } from "./fulfillment-queue"
import type { PackageRow } from "./fulfillment-queue"
import { takeOurInvoices } from "./invoice-ours"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Sends what the packages of a channel wait for (T-P7a; pazaryeri.md §7,
 * standard §3): each package's steps in order (Picking, Invoiced, the own
 * carrier's tracking number), then the agreed carrier's label where the
 * channel gives one. One run a channel at a time (its `fulfillment` key).
 * Runs while the channel is paused or its plan in grace (adr/0092 §7: a
 * sold order's package is always told).
 *
 * A failure waits (2 minutes doubling to an hour) and is tried again; the
 * third, or one that will not pass by waiting (a refusal), is told to the
 * shop (`fulfillment_push_failed`: the bell, the e-mail, the Issues row
 * with Trendyol's sentence), at once when the package must be with the
 * carrier within a day. A 401/403 counts toward the channel's suspension
 * (`noteCallFailed`). A success closes the package's issues.
 */

/** A run's share: the rest waits for the next (two minutes). */
const BATCH = 50
const DAY_MS = 24 * 60 * 60 * 1000

const dueNow = (at: Date) => ({
  $or: [{ push_retry_after: null }, { push_retry_after: { $lte: at } }],
})

async function duePackages(
  container: Container,
  channel: MarketplaceChannelName,
  filters: Record<string, unknown>,
  at: Date
): Promise<PackageRow[]> {
  return await marketplaceOf(container).listMarketplacePackages(
    { channel, market: DEFAULT_MARKET, superseded_by: null, ...filters, ...dueNow(at) },
    { select: [...PACKAGE_FIELDS], order: { updated_at: "ASC" }, take: BATCH }
  )
}

async function failed(
  container: Container,
  channel: MarketplaceChannelName,
  row: PackageRow,
  error: unknown,
  at: Date
): Promise<void> {
  const issue = issueOf(error)
  const attempts = row.push_attempts + 1
  await marketplaceOf(container).updateMarketplacePackages({
    id: row.id,
    push_attempts: attempts,
    push_error: issue.code,
    // A refusal waiting will not change, or too many failures: stopped until the shop retries (D1)
    push_retry_after: pushRetryAfter(attempts, at, !issue.transient),
  })
  await noteCallFailed(container, channel, error, at)
  const shipBy = row.ship_by_at ? new Date(row.ship_by_at).getTime() : null
  const urgent = shipBy !== null && shipBy - at.getTime() < DAY_MS
  if (attempts >= PUSH_ATTEMPTS_TO_TELL || !issue.transient || urgent) {
    await reportIssues(
      container,
      channel,
      [
        {
          subject_type: "package",
          subject_id: row.id,
          trigger: "fulfillment_push_failed",
          // A package's issue is cleaned of the buyer's data before it is kept (standard §2)
          issue: { ...issue, text: stripBuyerData(issue.text) },
        },
      ],
      at
    )
  }
  logger.warn({
    event: "marketplaces.package_push_failed",
    channel,
    package_id: row.id,
    err: errorSummary(error),
  })
}

async function worked(container: Container, channel: MarketplaceChannelName, row: PackageRow) {
  await noteCallWorked(container, channel)
  await marketplaceOf(container).resolveIssues(
    channel,
    { subject_type: "package", subject_id: row.id },
    new Date()
  )
}

/** One package's waiting steps, in order; stops at the first failure. */
async function pushPackage(
  container: Container,
  channel: MarketplaceChannelName,
  first: PackageRow,
  at: Date
): Promise<void> {
  let row = first
  for (let guard = 0; guard < 3; guard += 1) {
    const step = nextPushStep(row, pushAbilityOf(channel))
    if (step === null) {
      if (row.push_target !== null) {
        await marketplaceOf(container).updateMarketplacePackages({ id: row.id, push_target: null })
      }
      return
    }
    try {
      await pushMarketplacePackageWorkflow(container as MedusaContainer).run({
        input: { package_id: row.id, channel, step },
      })
    } catch (error) {
      await failed(container, channel, row, error, at)
      return
    }
    await worked(container, channel, row)
    row = { ...row, last_pushed_status: step, push_attempts: 0, push_error: null }
  }
}

/** The invoice documents due (T-P7b): after the number, a link or the PDF. */
async function sendInvoiceDocuments(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  only: Record<string, unknown>,
  at: Date
): Promise<void> {
  if (!adapter.sendInvoice) {
    return
  }
  const rows = await duePackages(
    container,
    channel,
    { invoice_doc: { $ne: null }, invoice_link_sent_at: null, ...only },
    at
  )
  for (const row of rows.filter(invoiceDocDue)) {
    try {
      await sendMarketplaceInvoiceWorkflow(container as MedusaContainer).run({
        input: { package_id: row.id, channel },
      })
      await worked(container, channel, row)
    } catch (error) {
      await failed(container, channel, row, error, at)
    }
  }
}

/**
 * The channel's due packages, then its labels. `orderPackageIds` narrows
 * the run to one order's packages (a subscriber's quick try right after
 * the shop acted); the job runs them all.
 */
export async function pushChannelPackages(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  orderPackageIds?: readonly string[]
): Promise<void> {
  await underChannelLock(container, channel, "fulfillment", async () => {
    const at = new Date()
    const only = orderPackageIds ? { id: [...orderPackageIds] } : {}
    if (!orderPackageIds) {
      // Our e-invoice's number and document onto the packages first (T-P7b)
      await takeOurInvoices(container, channel, adapter, at).catch((error: unknown) => {
        logger.warn({
          event: "marketplaces.invoice_take_failed",
          channel,
          err: errorSummary(error),
        })
      })
    }
    // A package with the shop's cancel waiting is not moved on (T-P8 follow-up): an
    // Invoiced sent first would make the marketplace refuse the cancel
    const pushes = await duePackages(
      container,
      channel,
      { push_target: { $ne: null }, cancel_request: null, ...only },
      at
    )
    for (const row of pushes) {
      await pushPackage(container, channel, row, at)
    }
    await sendInvoiceDocuments(container, channel, adapter, only, at)
    if (
      !adapter.marketplaceLabel ||
      !adapter.capabilities({ market: DEFAULT_MARKET }).marketplaceLabel
    ) {
      return
    }
    const labels = await duePackages(
      container,
      channel,
      {
        fulfillment_mode: "marketplace_label",
        fulfillment_id: { $ne: null },
        cargo_tracking_number: { $ne: null },
        label_stored_at: null,
        ...only,
      },
      at
    )
    for (const row of labels) {
      try {
        await storeMarketplaceLabelWorkflow(container as MedusaContainer).run({
          input: { package_id: row.id, channel },
        })
        await worked(container, channel, row)
      } catch (error) {
        await failed(container, channel, row, error, at)
      }
    }
  })
}
