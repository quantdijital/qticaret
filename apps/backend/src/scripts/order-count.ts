import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { tenantResultLine } from "@qticaret/types/control-plane"
import type { OrderCountResult } from "@qticaret/types/control-plane"

/**
 * Every order the shop ever took (F16.11): archived and cancelled ones
 * too (the usage report leaves them out), draft orders not (never placed).
 * The control plane asks it at a closing and before a setup's removal:
 * any order keeps the shop's data for its legal window.
 */
export async function countAllOrders(container: Pick<MedusaContainer, "resolve">): Promise<number> {
  const answer = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id"],
    filters: { is_draft_order: false },
    pagination: { skip: 0, take: 1 },
  })
  return answer.metadata?.count ?? answer.data.length
}

/**
 * Usage: pnpm --filter @qticaret/backend tenant:order-count
 *
 * Prints one result line (`QT_TENANT_RESULT {"status":"counted","orders":n}`).
 * A failure prints none and exits non-zero: the control plane reads that as
 * unknown, and keeps the data.
 */
export default async function orderCount({ container }: ExecArgs): Promise<void> {
  const result: OrderCountResult = { status: "counted", orders: await countAllOrders(container) }
  process.stdout.write(`${tenantResultLine(result)}\n`)
}
