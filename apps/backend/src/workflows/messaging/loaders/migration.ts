import type { ICustomerModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { MigrationInviteVars } from "../../../lib/messaging/templates"
import { claimToken } from "../../../lib/migration/claim"
import { anyEmailOf } from "../../../lib/migration/customer-record"
import { MIGRATION_MODULE } from "../../../modules/migration"
import type MigrationModuleService from "../../../modules/migration/service"
import { brandOf } from "../brand"
import type { Loaded } from "./types"

type Container = Pick<MedusaContainer, "resolve">

/** The storefront page that opens an account (F18 builds it), the address filled in. */
export const REGISTER_PATH = "/hesap/kayit"
/** The storefront's sign-in page: for one who has an account here already, the same key along. */
export const SIGN_IN_PATH = "/hesap/giris"

/**
 * A moved customer's invitation (F14.5): to their own address, with the
 * key that lets the account they open (or have opened) take what moved;
 * none once the record was taken. One whose address has an account here
 * already (opened before the move or since) is sent to sign in with the
 * same key, never to a sign-up form their address would be refused on.
 * No address in the link. The link needs the storefront's address:
 * without a domain nothing is sent.
 */
export async function loadMigrationInvite(
  container: Container,
  customerId: string
): Promise<Loaded<MigrationInviteVars> | null> {
  const customers = container.resolve<ICustomerModuleService>(Modules.CUSTOMER)
  const [customer] = await customers.listCustomers(
    { id: customerId, has_account: false },
    { take: 1 }
  )
  const [item] = await container
    .resolve<MigrationModuleService>(MIGRATION_MODULE)
    .listMigrationItems(
      { kind: "customer", target_id: customerId },
      { take: 1, select: ["adopted_at"] }
    )
  const { storefrontUrl } = await brandOf(container)
  if (!customer?.email || !item || item.adopted_at || !storefrontUrl) {
    return null
  }
  // Whatever the case the account's address was written in: the claim compares lower-cased
  const [account] = await customers.listCustomers(
    { ...anyEmailOf([customer.email]), has_account: true },
    { take: 1, select: ["id"] }
  )
  const path = account ? SIGN_IN_PATH : REGISTER_PATH
  return {
    vars: {
      registerUrl: `${storefrontUrl}${path}?${new URLSearchParams({ davet: claimToken(customer.id) }).toString()}`,
      ...(account ? { signIn: true } : {}),
    },
    recipients: { email: customer.email },
    receiverId: customer.id,
    resourceType: "customer",
  }
}
