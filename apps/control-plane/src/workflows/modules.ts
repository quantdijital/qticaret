import type { MedusaContainer } from "@medusajs/framework/types"
import { AI_CREDITS_MODULE } from "../modules/ai-credits"
import type AiCreditsModuleService from "../modules/ai-credits/service"
import { BILLING_MODULE } from "../modules/billing"
import type BillingModuleService from "../modules/billing/service"
import { CP_APPEARANCE_MODULE } from "../modules/cp-appearance"
import type CpAppearanceModuleService from "../modules/cp-appearance/service"
import { CP_PUSH_MODULE } from "../modules/cp-push"
import type CpPushModuleService from "../modules/cp-push/service"
import { EMAIL_SENDING_MODULE } from "../modules/email-sending"
import type EmailSendingModuleService from "../modules/email-sending/service"
import { MAILBOX_MODULE } from "../modules/mailbox"
import type MailboxModuleService from "../modules/mailbox/service"
import { FLEET_MODULE } from "../modules/fleet"
import type FleetModuleService from "../modules/fleet/service"
import { PLANS_MODULE } from "../modules/plans"
import type PlansModuleService from "../modules/plans/service"
import { PROVISIONING_MODULE } from "../modules/provisioning"
import type ProvisioningModuleService from "../modules/provisioning/service"
import { STAFF_DIRECTORY_MODULE } from "../modules/staff-directory"
import type StaffDirectoryModuleService from "../modules/staff-directory/service"
import { SUPPORT_DESK_MODULE } from "../modules/support-desk"
import type SupportDeskModuleService from "../modules/support-desk/service"
import { TENANTS_MODULE } from "../modules/tenants"
import type TenantsModuleService from "../modules/tenants/service"
import { VAULT_MODULE } from "../modules/vault"
import type VaultModuleService from "../modules/vault/service"

type Container = Pick<MedusaContainer, "resolve">

export const tenantsIn = (container: Container) =>
  container.resolve<TenantsModuleService>(TENANTS_MODULE)

export const plansIn = (container: Container) => container.resolve<PlansModuleService>(PLANS_MODULE)

export const vaultIn = (container: Container) => container.resolve<VaultModuleService>(VAULT_MODULE)

export const fleetIn = (container: Container) => container.resolve<FleetModuleService>(FLEET_MODULE)

export const provisioningIn = (container: Container) =>
  container.resolve<ProvisioningModuleService>(PROVISIONING_MODULE)

export const billingIn = (container: Container) =>
  container.resolve<BillingModuleService>(BILLING_MODULE)

export const emailSendingIn = (container: Container) =>
  container.resolve<EmailSendingModuleService>(EMAIL_SENDING_MODULE)

export const aiCreditsIn = (container: Container) =>
  container.resolve<AiCreditsModuleService>(AI_CREDITS_MODULE)

export const supportDeskIn = (container: Container) =>
  container.resolve<SupportDeskModuleService>(SUPPORT_DESK_MODULE)
export const mailboxIn = (container: Container) =>
  container.resolve<MailboxModuleService>(MAILBOX_MODULE)

export const appearanceIn = (container: Container) =>
  container.resolve<CpAppearanceModuleService>(CP_APPEARANCE_MODULE)

export const staffDirectoryIn = (container: Container) =>
  container.resolve<StaffDirectoryModuleService>(STAFF_DIRECTORY_MODULE)
export const cpPushIn = (container: Container) =>
  container.resolve<CpPushModuleService>(CP_PUSH_MODULE)
