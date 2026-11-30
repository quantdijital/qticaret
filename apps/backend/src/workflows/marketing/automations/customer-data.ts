import type { MedusaContainer } from "@medusajs/framework/types"
import { MARKETING_AUTOMATIONS_MODULE } from "../../../modules/marketing-automations"
import type MarketingAutomationsModuleService from "../../../modules/marketing-automations/service"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"

type Container = Pick<MedusaContainer, "resolve">

/**
 * What the automations sent a customer (docs/27 M4; ids and a keyed hash)
 * goes with them on erasure (adr/0041 §6): the rows of their account and
 * the rows keyed by an address of theirs, a subscriber's welcome before
 * they had an account among them. Run again, it removes nothing more.
 */
export async function eraseAutomationSends(
  container: Container,
  customerId: string,
  addresses: string[]
): Promise<number> {
  const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
  const automations = container.resolve<MarketingAutomationsModuleService>(
    MARKETING_AUTOMATIONS_MODULE
  )
  const hashes = [
    ...new Set(addresses.flatMap((address) => messaging.recipientOf("email", address)?.hash ?? [])),
  ]
  const [byCustomer, byAddress] = await Promise.all([
    automations.listAutomationSends({ customer_id: customerId }, { select: ["id"] }),
    hashes.length > 0
      ? automations.listAutomationSends({ recipient_hash: hashes }, { select: ["id"] })
      : Promise.resolve([]),
  ])
  const ids = [...new Set([...byCustomer, ...byAddress].map((row) => row.id))]
  if (ids.length > 0) {
    await automations.deleteAutomationSends(ids)
  }
  return ids.length
}
