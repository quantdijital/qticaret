import type { ICustomerModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type {
  MigrationInviteSignInVars,
  MigrationInviteVars,
} from "../../../lib/messaging/templates"
import { claimToken } from "../../../lib/migration/claim"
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
 * A moved customer's invitation (F14.5): to their own address, a link to
 * the storefront's `path` with the key that lets the account they open
 * (or have opened) take what moved; none once the record was taken. No
 * address in the link. The link needs the storefront's address: without
 * a domain nothing is sent. Which of the two invitations a customer gets
 * (sign-up, or sign-in for an address with an account here) is decided
 * as they are sent (`sendInvites`).
 */
async function loadInvite(
  container: Container,
  customerId: string,
  path: string
): Promise<{ url: string; email: string; id: string } | null> {
  const [customer] = await container
    .resolve<ICustomerModuleService>(Modules.CUSTOMER)
    .listCustomers({ id: customerId, has_account: false }, { take: 1 })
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
  return {
    url: `${storefrontUrl}${path}?${new URLSearchParams({ davet: claimToken(customer.id) }).toString()}`,
    email: customer.email,
    id: customer.id,
  }
}

/** "Hesabınızı açın": the sign-up page with the key. */
export async function loadMigrationInvite(
  container: Container,
  customerId: string
): Promise<Loaded<MigrationInviteVars> | null> {
  const invite = await loadInvite(container, customerId, REGISTER_PATH)
  return invite
    ? {
        vars: { registerUrl: invite.url },
        recipients: { email: invite.email },
        receiverId: invite.id,
        resourceType: "customer",
      }
    : null
}

/** "Önceki siparişlerinizi hesabınıza alın": the sign-in page with the same key. */
export async function loadMigrationInviteSignIn(
  container: Container,
  customerId: string
): Promise<Loaded<MigrationInviteSignInVars> | null> {
  const invite = await loadInvite(container, customerId, SIGN_IN_PATH)
  return invite
    ? {
        vars: { signInUrl: invite.url },
        recipients: { email: invite.email },
        receiverId: invite.id,
        resourceType: "customer",
      }
    : null
}
