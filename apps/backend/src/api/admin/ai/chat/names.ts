import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import type { Block } from "../../../../lib/ai/chat/blocks"
import { withCustomerNames } from "../../../../lib/ai/chat/names"
import type { CustomerRefs } from "../../../../lib/ai/chat/names"
import { decide } from "../../../../lib/staff/permissions"
import { staffRoleOf } from "../../../http/staff-guard"
import { customerNamesOf } from "../../reports/customers/read"

/** The panel route whose answer names customers: who may read it may read their names here. */
const CUSTOMERS_ROUTE = "/admin/reports/customers"

/**
 * Kept blocks as the signed-in person is answered them (adr/0093 §4): a
 * customer's alias turned into their name as it is now, read in one
 * query for all the messages. Only for a role that may read the
 * customers report; anyone else is given the blocks as kept, aliases
 * and all.
 */
export async function namedBlocks(
  req: AuthenticatedMedusaRequest,
  messages: readonly { blocks: readonly Block[]; refs: CustomerRefs }[]
): Promise<Block[][]> {
  const ids = [...new Set(messages.flatMap((message) => Object.values(message.refs)))]
  if (ids.length === 0) {
    return messages.map((message) => [...message.blocks])
  }
  const role = await staffRoleOf(req)
  if (role === null || role === undefined || !decide(role, "GET", CUSTOMERS_ROUTE).allowed) {
    return messages.map((message) => [...message.blocks])
  }
  const names = await customerNamesOf(req.scope, ids)
  return messages.map((message) => withCustomerNames(message.blocks, message.refs, names))
}
