import type { RemoteOrder } from "../../lib/marketplaces/adapter"
import { remoteTotalOf } from "../../lib/marketplaces/order-plan"
import { CLOSED_STAGES, PICKED_STAGES } from "../../lib/marketplaces/stages"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { noteAttempt, staleClaimBefore } from "./orders-attempts"
import { cancelBoundOrder } from "./orders-cancel"
import { matchCancelledLines } from "./orders-edit"
import { hold, releaseHolds } from "./orders-holds"
import { placedOrderOf } from "./orders-reads"
import { importOrder, listingsFor, orderIssue } from "./orders-import"
import type { OrderContext } from "./orders-import"
import { lineRowsOf, packageRowsOf, releaseLine, writePackages } from "./orders-rows"
import type { OrderRow } from "./orders-rows"

/**
 * One marketplace order's packages as read now, applied (pazaryeri.md §5,
 * §6 `applyPackageChangeWorkflow`). One order per remote order number,
 * whatever its packages do: a split moves lines, a cancel lets their units
 * go, an awaiting package is only a hold (a reservation without an order,
 * adr/0092 §3) until it is created. Runs under the channel's orders key.
 */

const isLive = (pkg: RemoteOrder) =>
  pkg.stage !== "awaiting" && pkg.stage !== "unknown" && !CLOSED_STAGES.has(pkg.stage)

/** Rows an import may still take (`importing` only once its claim went stale). */
const PENDING_STATES = new Set<OrderRow["state"]>(["awaiting", "unmatched", "failed", "importing"])

async function orderRowOf(context: OrderContext, number: string): Promise<OrderRow | null> {
  const [row] = await marketplaceOf(context.container).listMarketplaceOrders(
    { channel: context.channel, market: DEFAULT_MARKET, remote_order_number: number },
    { take: 1, select: ["id", "remote_order_number", "order_id", "state", "import_attempts"] }
  )
  return (row as OrderRow | undefined) ?? null
}

async function claimRow(
  context: OrderContext,
  packages: readonly RemoteOrder[],
  state: OrderRow["state"]
): Promise<OrderRow> {
  const [first] = packages
  if (!first) {
    throw new Error("marketplaces: an order without packages")
  }
  const row = await marketplaceOf(context.container).createMarketplaceOrders({
    channel: context.channel,
    market: DEFAULT_MARKET,
    remote_order_number: first.remoteOrderNumber,
    state,
    currency: first.currency,
    remote_total: remoteTotalOf(packages),
    remote_status: first.remoteStatus,
    buyer_kind: first.buyerKind ?? "individual",
  })
  return row
}

/**
 * One run imports the row: the claim it holds, `failed` when it throws
 * (review C1), counted and waiting longer each time (review, low).
 */
async function runImport(
  context: OrderContext,
  row: OrderRow,
  packages: readonly RemoteOrder[],
  lookUpPlaced = false
) {
  try {
    await importOrder(context, { ...row, state: "importing" }, packages, lookUpPlaced)
  } catch (error) {
    await noteAttempt(context, row, true)
    throw error
  }
}

/** An order of ours: packages and lines follow, cancelled units go; all gone cancels it. */
async function syncOpen(context: OrderContext, row: OrderRow, packages: readonly RemoteOrder[]) {
  const before = new Map(
    (await packageRowsOf(context, row.id)).map((pkg) => [pkg.remote_package_id, pkg.stage])
  )
  const listings = await listingsFor(context, packages)
  const rows = await writePackages(context, row.id, packages, listings, {})
  const lines = await lineRowsOf(
    context,
    [...rows.values()].map((pkg) => pkg.id)
  )
  const issues: IssueInput[] = []
  const marketplace = marketplaceOf(context.container)
  for (const pkg of packages) {
    const remoteId = pkg.remotePackageId ?? pkg.remoteOrderNumber
    const pkgRow = rows.get(remoteId)
    const closed = pkg.stage === "cancelled" || pkg.stage === "unsupplied"
    const was = before.get(remoteId)
    if (closed && was && PICKED_STAGES.has(was as RemoteOrder["stage"])) {
      issues.push(
        orderIssue(
          row.remote_order_number,
          "order_cancelled_after_pick",
          "state_conflict",
          `Paket ${remoteId}: ${pkg.remoteStatus}`
        )
      )
    }
    for (const remote of pkg.lines) {
      const line = lines.find(
        (each) =>
          each.remote_line_id === remote.remoteLineId && each.marketplace_package_id === pkgRow?.id
      )
      if (!line) {
        continue
      }
      if ((closed || remote.cancelled) && line.cancelled_quantity < line.quantity) {
        await releaseLine(context, line)
        await marketplace.updateMarketplaceOrderLines({
          id: line.id,
          cancelled_quantity: line.quantity,
        })
        line.cancelled_quantity = line.quantity
      }
    }
  }
  try {
    if (lines.length > 0 && lines.every((line) => line.cancelled_quantity >= line.quantity)) {
      if (row.order_id) {
        await cancelBoundOrder(context, { ...row, order_id: row.order_id })
      } else {
        await marketplace.updateMarketplaceOrders({ id: row.id, state: "cancelled" })
      }
    } else if (row.order_id) {
      // A part cancel: the order lowered to what still ships (O6)
      const edited = await matchCancelledLines(context, { ...row, order_id: row.order_id }, lines)
      if (edited) {
        issues.push(edited)
      }
    }
  } finally {
    await reportIssues(context.container, context.channel, issues, context.at)
  }
}

/** A package in a status word we do not know: an issue, nothing else (review O3). */
async function noteUnknown(
  context: OrderContext,
  number: string,
  packages: readonly RemoteOrder[]
) {
  const unknown = packages.filter((pkg) => pkg.stage === "unknown")
  if (unknown.length === 0) {
    return
  }
  await reportIssues(context.container, context.channel, [
    orderIssue(
      number,
      "order_import_failed",
      "state_conflict",
      `Tanınmayan paket durumu: ${unknown.map((pkg) => pkg.remoteStatus).join(", ")}`
    ),
  ])
}

interface PendingRead {
  live: boolean
  allClosed: boolean
  awaiting: RemoteOrder[]
}

/**
 * A row not yet open (awaiting, unmatched, failed, a dead import) as its
 * packages stand now. A live order is imported by the run whose claim
 * took (review C2, C1-3); a dead run's `importing` row is claimed back
 * whatever its packages do, so it never sticks (delta O1). A failed or
 * dead import may have placed an order it never wrote down: when every
 * package closed it is looked for and cancelled too (delta O1, O2, D6).
 */
async function applyPending(
  context: OrderContext,
  row: OrderRow,
  read: PendingRead,
  packages: readonly RemoteOrder[]
) {
  const marketplace = marketplaceOf(context.container)
  const suspect =
    row.state === "failed" || row.state === "importing" || (row.import_attempts ?? 0) > 0
  let current = row
  if (read.live || row.state === "importing") {
    const claimed = await marketplace.claimOrderImport(row.id, staleClaimBefore())
    if (!claimed) {
      return
    }
    current = { ...row, order_id: claimed.order_id, state: "importing" }
    if (read.live) {
      await releaseHolds(context, current)
      await runImport(context, current, packages, suspect)
      return
    }
  }
  const bound =
    current.order_id ??
    (read.allClosed && suspect
      ? await placedOrderOf(context.container, context.channel, current.remote_order_number)
      : null)
  if (read.allClosed && bound) {
    await syncOpen(context, { ...current, order_id: bound }, packages)
  } else if (read.allClosed) {
    await releaseHolds(context, current)
    await writePackages(context, current.id, packages, new Map(), {})
    await marketplace.updateMarketplaceOrders({ id: current.id, state: "cancelled" })
  } else if (
    (current.state === "failed" || current.state === "importing") &&
    !bound &&
    read.awaiting.length > 0
  ) {
    await releaseHolds(context, current)
    await hold(context, current, read.awaiting)
  } else {
    await writePackages(context, current.id, packages, new Map(), {})
    if (current.state === "importing") {
      // Claimed back from a dead run with nothing to place now: counted, read again later
      await noteAttempt(context, current, true)
    }
  }
}

/** Applies one order's packages read in a window (all the same remote order number). */
export async function applyOrder(
  context: OrderContext,
  packages: readonly RemoteOrder[]
): Promise<void> {
  const number = packages[0]?.remoteOrderNumber
  if (!number) {
    return
  }
  const row = await orderRowOf(context, number)
  const live = packages.some(isLive)
  const awaiting = packages.filter((pkg) => pkg.stage === "awaiting")
  // A status word we do not know is neither live nor closed: nothing moves, the shop is told (review O3)
  const allClosed = packages.every((pkg) => CLOSED_STAGES.has(pkg.stage))
  await noteUnknown(context, number, packages)
  if (!row) {
    if (allClosed || (!live && awaiting.length === 0)) {
      return
    }
    // The unique order number is the claim of a new row: one run creates it
    const claimed = await claimRow(context, packages, live ? "importing" : "awaiting")
    if (live) {
      await runImport(context, claimed, packages)
    } else {
      await hold(context, claimed, awaiting)
    }
    return
  }
  if (PENDING_STATES.has(row.state)) {
    await applyPending(context, row, { live, allClosed, awaiting }, packages)
    return
  }
  if (row.state === "open") {
    await syncOpen(context, row, packages)
    return
  }
  if (live) {
    // A cancelled order live again: not placed by itself, the shop decides (review O3)
    await reportIssues(context.container, context.channel, [
      orderIssue(
        number,
        "order_import_failed",
        "state_conflict",
        "İptal sayılan sipariş yeniden açık"
      ),
    ])
  }
  await writePackages(context, row.id, packages, new Map(), {})
}
