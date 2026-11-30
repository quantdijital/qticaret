import type { MedusaContainer } from "@medusajs/framework/types"
import type {
  EmailForwardAutoOffReason,
  EmailForwardStopReason,
  TenantStatus,
} from "@qticaret/types/control-plane"
import { emailSendingIn, mailboxIn, tenantsIn } from "../../workflows/modules"
import type { RelaySender } from "../email-relay/relay"
import type { ForwardShop, ForwardStore } from "./forward"
import type { ForwardingState, TargetState } from "./manage"
import { openAddress } from "./targets"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Forwarding's records (docs/27 M6), from the `email_sending` module: the
 * shop's sender, its setting row, targets (sealed) and routes. Read by the
 * panel's calls (`loadForwarding`) and the inbound hook (`forwardStoreIn`).
 */

export interface LoadedForwarding {
  tenantId: string
  shopName: string
  status: TenantStatus
  sender: { domain: string; status: RelaySender["status"]; sesTenantName: string } | null
  /** The shop's mailboxes are on (docs/27 M7): its mailbox domain is held. */
  mailboxesOn: boolean
  row: {
    id: string
    enabled: boolean
    catch_all_target_id: string | null
    mx_state: ForwardShop["mxState"]
    auto_off_reason: EmailForwardAutoOffReason | null
    ses_tenant_name: string | null
  } | null
  targets: {
    id: string
    status: "pending" | "verified"
    address_hash: string
    address_sealed: string
    code_hash: string | null
    code_expires_at: Date | null
    code_sent_at: Date | null
    code_attempts: number
    stopped_reason: EmailForwardStopReason | null
  }[]
  routes: { id: string; local_part: string; target_id: string }[]
}

const asDate = (value: Date | string | null): Date | null =>
  value === null ? null : value instanceof Date ? value : new Date(value)

/** The shop's forwarding as stored; null when there is no such shop. */
export async function loadForwarding(
  container: Container,
  tenantId: string
): Promise<LoadedForwarding | null> {
  const [tenant] = await tenantsIn(container).listTenants(
    { id: tenantId },
    { select: ["id", "status", "name"], take: 1 }
  )
  if (!tenant) {
    return null
  }
  const module = emailSendingIn(container)
  const [sender] = await module.listEmailSenders({ tenant_id: tenantId }, { take: 1 })
  const [row] = await module.listEmailForwardings({ tenant_id: tenantId }, { take: 1 })
  const mailboxDomains = await mailboxIn(container).listMailboxDomains(
    { tenant_id: tenantId },
    { take: 1 }
  )
  const targets = await module.listEmailForwardTargets(
    { tenant_id: tenantId },
    { order: { created_at: "ASC" }, take: 50 }
  )
  const routes = await module.listEmailForwardRoutes(
    { tenant_id: tenantId },
    { order: { local_part: "ASC" }, take: 100 }
  )
  return {
    tenantId,
    shopName: tenant.name,
    status: tenant.status,
    sender: sender
      ? { domain: sender.domain, status: sender.status, sesTenantName: sender.ses_tenant_name }
      : null,
    mailboxesOn: mailboxDomains.length > 0,
    row: row
      ? {
          id: row.id,
          enabled: row.enabled,
          catch_all_target_id: row.catch_all_target_id,
          mx_state: row.mx_state,
          auto_off_reason: row.auto_off_reason,
          ses_tenant_name: row.ses_tenant_name,
        }
      : null,
    targets: targets.map((target) => ({
      id: target.id,
      status: target.status,
      address_hash: target.address_hash,
      address_sealed: target.address_sealed,
      code_hash: target.code_hash,
      code_expires_at: asDate(target.code_expires_at),
      code_sent_at: asDate(target.code_sent_at),
      code_attempts: target.code_attempts,
      stopped_reason: target.stopped_reason,
    })),
    routes: routes.map((route) => ({
      id: route.id,
      local_part: route.local_part,
      target_id: route.target_id,
    })),
  }
}

export function stateOf(
  loaded: LoadedForwarding,
  sender: NonNullable<LoadedForwarding["sender"]>
): ForwardingState {
  return {
    domain: sender.domain,
    senderVerified: sender.status === "verified",
    mailboxesOn: loaded.mailboxesOn,
    enabled: loaded.row?.enabled ?? false,
    catchAllTargetId: loaded.row?.catch_all_target_id ?? null,
    targets: loaded.targets.map((target): TargetState => ({
      id: target.id,
      status: target.status,
      addressHash: target.address_hash,
      codeHash: target.code_hash,
      codeExpiresAt: target.code_expires_at,
      codeSentAt: target.code_sent_at,
      codeAttempts: target.code_attempts,
    })),
    routes: loaded.routes.map((route) => ({
      id: route.id,
      localPart: route.local_part,
      targetId: route.target_id,
    })),
  }
}

export interface ForwardingSettingValues {
  enabled?: boolean
  catch_all_target_id?: string | null
  mx_state?: "ours" | "missing" | "other" | "unknown"
  mx_checked_at?: Date
  auto_off_reason?: EmailForwardAutoOffReason | null
  auto_off_at?: Date | null
  ses_tenant_name?: string | null
}

/** The shop's setting row changed, or made with these values. */
export async function saveForwardingSetting(
  container: Container,
  tenantId: string,
  values: ForwardingSettingValues
): Promise<void> {
  const module = emailSendingIn(container)
  const [row] = await module.listEmailForwardings({ tenant_id: tenantId }, { take: 1 })
  await (row
    ? module.updateEmailForwardings({ id: row.id, ...values })
    : module.createEmailForwardings({ tenant_id: tenantId, ...values }))
}

/** The inbound hook's reads and claims. */
export function forwardStoreIn(container: Container): ForwardStore {
  const module = emailSendingIn(container)
  return {
    shopForDomain: async (domain) => {
      const [sender] = await module.listEmailSenders({ domain }, { take: 1 })
      const loaded = sender ? await loadForwarding(container, sender.tenant_id) : null
      if (!loaded?.sender || !loaded.row) {
        return null
      }
      return {
        tenantId: loaded.tenantId,
        status: loaded.status,
        shopName: loaded.shopName,
        domain: loaded.sender.domain,
        sesTenantName: loaded.sender.sesTenantName,
        senderStatus: loaded.sender.status,
        enabled: loaded.row.enabled,
        mxState: loaded.row.mx_state,
        catchAllTargetId: loaded.row.catch_all_target_id,
        routes: new Map(loaded.routes.map((route) => [route.local_part, route.target_id])),
        verifiedTargets: new Set(
          loaded.targets.filter((target) => target.status === "verified").map((target) => target.id)
        ),
      } satisfies ForwardShop
    },
    targetAddress: async (tenantId, targetId) => {
      const [target] = await module.listEmailForwardTargets(
        { id: targetId, tenant_id: tenantId, status: "verified" },
        { take: 1 }
      )
      return target ? openAddress(tenantId, target.address_sealed) : null
    },
    claim: (input) => module.claimForward(input),
    settle: (id, messageId) => module.settleForward(id, messageId),
    takeDay: async (tenantId, day, cap) =>
      (await module.takeForwardCount({ tenantId, scope: "forwards", day }, cap)) !== null,
    giveBackDay: (tenantId, day) =>
      module.giveBackForwardCount({ tenantId, scope: "forwards", day }),
  }
}
