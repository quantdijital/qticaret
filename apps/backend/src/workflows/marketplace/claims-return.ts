import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ConflictError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import { issueOf } from "../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { RETURN_REQUESTS_MODULE } from "../../modules/return-requests"
import type ReturnRequestsModuleService from "../../modules/return-requests/service"
import { approveReturnWorkflow } from "../returns/approve-return"
import { receiveReturnWorkflow, refundReturn } from "../returns/receive-return"
import { assertClaimLines } from "./claims-lines"
import { CLAIM_FIELDS, MAX_CLAIM_ATTEMPTS, claimRetryAfter, returnLinesOf } from "./claims-rows"
import type { ClaimRow } from "./claims-rows"
import type { ClaimContext } from "./claims-sync"
import { reportIssues } from "./issues"
import { MARKETPLACE_EDITOR } from "./orders-edit"
import { marketplaceOf } from "./listings-context"

/**
 * An approved claim recorded on its Medusa order (T-P8): a return request
 * of ours (adr/0032) for the accepted units, approved, received (back in
 * stock when the shop chose so, else counted without stock: Medusa's
 * dismissal) and refunded through our refund on the order's payment. A
 * marketplace order's payment is the system provider's: the refund moves
 * no money (the marketplace pays the buyer back), the books see the sale
 * and its return (adr/0092 §2). A claim accepted by the marketplace on its
 * own is not restocked: no one has looked at the parcel.
 *
 * Each step reads the request's status first: a run that died midway goes
 * on from where it stopped, never a second request or refund (the request
 * is found by its note, `marketplace-claim:<id>`, even when the row did
 * not keep its id). Failures back off; five stop it as `failed` and say so.
 */

export const claimNote = (row: Pick<ClaimRow, "id">) => `marketplace-claim:${row.id}`

async function requestOf(container: MedusaContainer, row: ClaimRow) {
  const service = container.resolve<ReturnRequestsModuleService>(RETURN_REQUESTS_MODULE)
  const filter = row.return_request_id
    ? { id: row.return_request_id }
    : { order_id: row.order_id ?? "", note: claimNote(row) }
  const [found] = await service.listReturnRequests(filter, { take: 1 })
  return found ?? null
}

/**
 * Where an approved claim stands before it is recorded: nothing accepted
 * (`skipped`), its order or an accepted unit's line not imported yet
 * (`unbound`: kept, bound and recorded once they are, `claims-bind.ts`),
 * else ready. Never a part of the units recorded for the whole.
 */
export function recordReadiness(
  row: Pick<ClaimRow, "order_id" | "items">
): "ready" | "unbound" | "skipped" {
  const accepted = row.items.filter((item) => item.stage === "accepted")
  if (accepted.length === 0) {
    return "skipped"
  }
  return row.order_id && accepted.every((item) => item.line_item_id) ? "ready" : "unbound"
}

/** The provider of the import's own payment (scripts/bootstrap/constants.ts). */
export const SYSTEM_PAYMENT_PROVIDER = "pp_system_default"

/**
 * Defence (T-P8 follow-up): a marketplace order is paid on the system
 * provider only (the import's own payment), so its refund moves no money.
 * An order with any other provider's payment is not refunded here.
 */
export async function assertSystemPayments(
  container: Pick<MedusaContainer, "resolve">,
  orderId: string
): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "payment_collections.payments.provider_id"],
    filters: { id: orderId },
  })
  const order = data[0] as
    | {
        payment_collections?:
          ({ payments?: ({ provider_id?: string | null } | null)[] | null } | null)[] | null
      }
    | undefined
  const providers = (order?.payment_collections ?? []).flatMap((collection) =>
    (collection?.payments ?? []).map((payment) => payment?.provider_id ?? null)
  )
  // No payment at all is not proof of the import's own payment either (PR #655 low)
  if (
    providers.length === 0 ||
    providers.some((provider) => provider !== SYSTEM_PAYMENT_PROVIDER)
  ) {
    throw new ConflictError("marketplaces.claim_refund_provider")
  }
}

/** Records one claim; the request's id, or its state when there is nothing to record now. */
export async function recordClaimReturn(
  container: MedusaContainer,
  row: ClaimRow
): Promise<{ state: "done" | "unbound" | "skipped"; id: string | null }> {
  const lines = returnLinesOf(row.items)
  const readiness = recordReadiness(row)
  if (readiness !== "ready" || !row.order_id) {
    return { state: readiness === "skipped" ? "skipped" : "unbound", id: null }
  }
  await assertSystemPayments(container, row.order_id)
  const service = container.resolve<ReturnRequestsModuleService>(RETURN_REQUESTS_MODULE)
  let request = await requestOf(container, row)
  if (!request) {
    // Written straight to the module: the checks `requestReturn` would make on its lines
    await assertClaimLines(container, row.order_id, lines)
  }
  request ??= await service.createReturnRequests({
    order_id: row.order_id,
    customer_id: null,
    kind: "return",
    reason: row.items.find((item) => item.stage === "accepted")?.reason ?? "other",
    note: claimNote(row),
    items: lines as unknown as Record<string, unknown>,
  })
  await marketplaceOf(container).moveClaim(row.id, ["approved"], { return_request_id: request.id })
  const staff = MARKETPLACE_EDITOR
  if (request.status === "requested") {
    await approveReturnWorkflow(container).run({
      input: { id: request.id, staff_id: staff, note: claimNote(row) },
    })
    request = { ...request, status: "approved" }
  }
  if (request.status === "approved") {
    const restock = row.restock && !row.auto_accepted
    await receiveReturnWorkflow(container).run({
      input: {
        id: request.id,
        staff_id: staff,
        items: restock ? lines : [],
        damaged: restock ? [] : lines,
        refused: [],
        refund_shipping: false,
      },
    })
    request = { ...request, status: "received" }
  }
  if (request.status === "received") {
    await refundReturn(container, { id: request.id, staff_id: staff })
  }
  // A request moved by hand (rejected, cancelled) is not "done" (security review O2)
  const final = await requestOf(container, { ...row, return_request_id: request.id })
  if (final?.status !== "refunded") {
    throw new ConflictError("marketplaces.claim_record_incomplete")
  }
  return { state: "done", id: request.id }
}

/** The channel's approved claims not recorded yet, each with its attempts. */
export async function recordClaimReturns(context: ClaimContext): Promise<void> {
  const marketplace = marketplaceOf(context.container)
  const rows = (
    (await marketplace.listMarketplaceClaims(
      {
        channel: context.channel,
        market: DEFAULT_MARKET,
        status: "approved",
        record_state: "pending",
      },
      { select: [...CLAIM_FIELDS], take: 10, order: { updated_at: "ASC" } }
    )) as unknown as ClaimRow[]
  ).filter(
    (row) =>
      !row.record_retry_after || new Date(row.record_retry_after).getTime() <= context.at.getTime()
  )
  for (const row of rows) {
    try {
      const { state } = await recordClaimReturn(context.container as MedusaContainer, row)
      await marketplace.moveClaim(row.id, ["approved"], {
        record_state: state,
        record_error: null,
        record_retry_after: null,
      })
    } catch (error) {
      const issue = issueOf(error)
      const attempts = row.record_attempts + 1
      const stop = attempts >= MAX_CLAIM_ATTEMPTS
      await marketplace.moveClaim(row.id, ["approved"], {
        record_attempts: attempts,
        record_error: issue.code,
        record_retry_after: stop ? null : claimRetryAfter(attempts, context.at),
        ...(stop ? { record_state: "failed" } : {}),
      })
      logger.warn({
        event: "marketplaces.claim_record_failed",
        channel: context.channel,
        err: errorSummary(error),
      })
      if (stop) {
        await reportIssues(
          context.container,
          context.channel,
          [
            {
              subject_type: "order",
              subject_id: row.remote_order_number,
              trigger: "order_import_failed",
              issue: {
                code: "state_conflict",
                transient: false,
                text: "Onaylanan iade siparişe işlenemedi; siparişin iade kaydını kontrol edin",
                severity: "warning",
              },
            },
          ],
          context.at
        )
      }
    }
  }
}
