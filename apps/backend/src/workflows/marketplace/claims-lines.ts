import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ConflictError } from "../../lib/errors"
import { counted } from "../../lib/orders/returns"
import type { ReturnLine } from "../../lib/orders/returns"
import { RETURN_REQUESTS_MODULE } from "../../modules/return-requests"
import type ReturnRequestsModuleService from "../../modules/return-requests/service"
import { COUNTED_RETURN_STATUSES } from "../../modules/return-requests/states"

/**
 * A claim's return request is written straight to the module (it skips
 * `requestReturn`: no shopper, no window, its money is the marketplace's),
 * so its lines are checked here (PR #651 low, "createReturnRequests
 * validation"): every line is the order's own, each line once, and no line
 * asks more than the order holds less what earlier requests already
 * count. Ordered, not shipped, quantity: the marketplace ships the parcel.
 */

export interface OrderLineFacts {
  id: string
  quantity: number
}

/** Why the claim's lines cannot be recorded on the order; null when they can. */
export function claimLinesProblem(
  items: readonly OrderLineFacts[],
  earlier: readonly ReturnLine[],
  lines: readonly ReturnLine[]
): string | null {
  const ids = new Set(lines.map((line) => line.line_item_id))
  if (lines.length === 0 || ids.size !== lines.length) {
    return "marketplaces.claim_lines_invalid"
  }
  const ordered = new Map(items.map((item) => [item.id, item.quantity]))
  const taken = new Map<string, number>()
  for (const line of earlier) {
    taken.set(line.line_item_id, (taken.get(line.line_item_id) ?? 0) + line.quantity)
  }
  const wrong = lines.some((line) => {
    const left = (ordered.get(line.line_item_id) ?? 0) - (taken.get(line.line_item_id) ?? 0)
    return !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > left
  })
  return wrong ? "marketplaces.claim_lines_invalid" : null
}

/** Throws 409 when the claim's lines do not fit the order (see `claimLinesProblem`). */
export async function assertClaimLines(
  container: Pick<MedusaContainer, "resolve">,
  orderId: string,
  lines: readonly ReturnLine[]
): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "items.id", "items.quantity"],
    filters: { id: orderId },
  })
  const order = data[0] as
    { items?: ({ id?: string; quantity?: unknown } | null)[] | null } | undefined
  const items = (order?.items ?? []).flatMap((item) =>
    item?.id ? [{ id: item.id, quantity: Number(item.quantity ?? 0) }] : []
  )
  const earlier = await container
    .resolve<ReturnRequestsModuleService>(RETURN_REQUESTS_MODULE)
    .listReturnRequests(
      { order_id: orderId, status: [...COUNTED_RETURN_STATUSES] },
      { select: ["items", "received_items", "damaged_items", "refused_items"] }
    )
  const problem = claimLinesProblem(items, earlier.flatMap(counted), lines)
  if (problem) {
    throw new ConflictError(problem)
  }
}
