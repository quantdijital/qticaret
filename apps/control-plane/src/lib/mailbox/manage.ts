import { MAILBOX_HARD_MAX, MAILBOX_RESERVED_LOCAL_PARTS } from "@qticaret/types/control-plane"
import type { MailboxAction, MailboxMxState, MailboxRefusal } from "@qticaret/types/control-plane"

/**
 * A shop's mailbox change decided (docs/27 M7), apart from its writes (the
 * workflow applies the plan). Mailboxes need a verified sender (the
 * domain is the sender's: mail leaves through SES) and cannot be on
 * beside the free forwarding (M6): one of them takes the domain's MX, the
 * owner chooses which (the card says so). A new mailbox needs a free
 * place: the package's (`mailboxes_included`) and the paid extras, never
 * past `MAILBOX_HARD_MAX`; the count is taken again under a lock when
 * the place is reserved (`reserveMailbox`), this is the early answer.
 */

export interface AccountState {
  id: string
  localPart: string
  status: "creating" | "active" | "suspended" | "orphan"
}

export interface MailboxState {
  /** The verified sender's domain, or null. */
  domain: string | null
  senderReady: boolean
  /** The shop's mailbox domain row, when mailboxes are on. */
  enabled: { id: string; domain: string } | null
  forwardingOn: boolean
  included: number
  extra: number
  accounts: readonly AccountState[]
  pendingOrder: boolean
}

export type MailboxPlan =
  | { kind: "refused"; reason: MailboxRefusal }
  | { kind: "nothing" }
  | { kind: "enable"; domain: string }
  | { kind: "check"; domainId: string; domain: string }
  | { kind: "disable"; domainId: string; domain: string }
  | {
      kind: "create"
      domainId: string
      domain: string
      localPart: string
      name: string
      allowance: number
    }
  | { kind: "reset_password"; accountId: string; address: string }
  | { kind: "delete"; accountId: string; address: string }
  | { kind: "order"; count: number; requestedBy: string | null }

export interface PlanContext {
  /** The domain's MX now (read for `enable` only). */
  mx: MailboxMxState | null
}

const refused = (reason: MailboxRefusal): MailboxPlan => ({ kind: "refused", reason })

/** The places a shop has: the package's and the paid extras, held to the hard ceiling. */
export const allowanceOf = (state: Pick<MailboxState, "included" | "extra">): number =>
  Math.min(Math.max(state.included, 0) + Math.max(state.extra, 0), MAILBOX_HARD_MAX)

function planEnable(state: MailboxState, context: PlanContext): MailboxPlan {
  if (state.enabled) {
    return { kind: "nothing" }
  }
  if (!state.domain || !state.senderReady) {
    return refused("sender_not_ready")
  }
  if (state.forwardingOn) {
    return refused("forwarding_on")
  }
  if (context.mx === "forwarding") {
    return refused("mx_forwarding")
  }
  return { kind: "enable", domain: state.domain }
}

function planCreate(
  state: MailboxState,
  enabled: { id: string; domain: string },
  action: Extract<MailboxAction, { action: "create" }>
): MailboxPlan {
  if (state.forwardingOn) {
    return refused("forwarding_on")
  }
  if (MAILBOX_RESERVED_LOCAL_PARTS.includes(action.local_part)) {
    return refused("reserved")
  }
  if (state.accounts.some((account) => account.localPart === action.local_part)) {
    return refused("taken")
  }
  const allowance = allowanceOf(state)
  if (state.accounts.length >= allowance) {
    return refused("limit_reached")
  }
  return {
    kind: "create",
    domainId: enabled.id,
    domain: enabled.domain,
    localPart: action.local_part,
    name: action.name.trim(),
    allowance,
  }
}

export function planMailbox(
  state: MailboxState,
  action: MailboxAction,
  context: PlanContext
): MailboxPlan {
  if (action.action === "enable") {
    return planEnable(state, context)
  }
  if (action.action === "order") {
    return state.pendingOrder
      ? refused("order_pending")
      : { kind: "order", count: action.count, requestedBy: action.requested_by }
  }
  const enabled = state.enabled
  if (!enabled) {
    return refused("not_enabled")
  }
  const addressOf = (account: AccountState) => `${account.localPart}@${enabled.domain}`
  switch (action.action) {
    case "check":
      return { kind: "check", domainId: enabled.id, domain: enabled.domain }
    case "disable":
      return state.accounts.length > 0
        ? refused("not_empty")
        : { kind: "disable", domainId: enabled.id, domain: enabled.domain }
    case "create":
      return planCreate(state, enabled, action)
    case "reset_password": {
      // A mailbox still being made, or one a failed make left (O1), has no password to change
      const account = state.accounts.find(
        (each) =>
          each.id === action.mailbox_id && (each.status === "active" || each.status === "suspended")
      )
      return account
        ? { kind: "reset_password", accountId: account.id, address: addressOf(account) }
        : refused("not_found")
    }
    case "delete": {
      const account = state.accounts.find((each) => each.id === action.mailbox_id)
      return account
        ? { kind: "delete", accountId: account.id, address: addressOf(account) }
        : refused("not_found")
    }
  }
}
