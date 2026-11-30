import type { MedusaContainer } from "@medusajs/framework/types"
import { monthlyGrantOf } from "../ai-credits/rollover"
import { mailboxIn } from "../../workflows/modules"
import { allowanceOf } from "./manage"

type Container = Pick<MedusaContainer, "resolve">

/** A shop's mailbox allowance now: the package's places and the paid extras (docs/27 M7). */
export async function mailboxAllowance(
  container: Container,
  tenantId: string,
  now: Date = new Date()
): Promise<number> {
  const [included, extra] = await Promise.all([
    monthlyGrantOf(container, tenantId, now, "mailboxes_included"),
    mailboxIn(container).paidExtra(tenantId),
  ])
  return allowanceOf({ included, extra })
}
