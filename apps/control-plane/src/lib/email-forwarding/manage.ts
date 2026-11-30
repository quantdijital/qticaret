import {
  EMAIL_FORWARD_FROM_LOCAL,
  EMAIL_FORWARD_MAX_ROUTES,
  EMAIL_FORWARD_MAX_TARGETS,
} from "@qticaret/types/control-plane"
import type {
  EmailForwardMxState,
  EmailForwardingAction,
  EmailForwardingRefusal,
} from "@qticaret/types/control-plane"
import { addressOnDomain } from "../email-relay/dns-records"
import { CODE_MAX_ATTEMPTS, CODE_RESEND_MS } from "./codes"

/**
 * A shop's forwarding change decided (docs/27 M6), apart from its writes
 * (the workflow applies the plan). A target is used only once verified; a
 * route may point at a pending one (it forwards once verified). Turning
 * forwarding on needs a verified sender (DKIM) and an MX that is ours.
 * A target on the shop's own domain is refused (it would loop). The
 * day's code e-mails and attempts are counted when the plan is applied
 * (`code-limits.ts`): the plan reads a moment's state, the counts must not.
 */

export interface TargetState {
  id: string
  status: "pending" | "verified"
  addressHash: string
  codeHash: string | null
  codeExpiresAt: Date | null
  codeSentAt: Date | null
  codeAttempts: number
}

export interface ForwardingState {
  domain: string
  senderVerified: boolean
  /** The shop's mailboxes are on (docs/27 M7): forwarding cannot be turned on beside them. */
  mailboxesOn: boolean
  enabled: boolean
  catchAllTargetId: string | null
  targets: readonly TargetState[]
  routes: readonly { id: string; localPart: string; targetId: string }[]
}

export type ForwardingPlan =
  | { kind: "refused"; reason: EmailForwardingRefusal }
  | { kind: "set"; enabled: boolean; catchAllTargetId: string | null }
  | { kind: "add_target"; address: string; addressHash: string }
  | { kind: "send_code"; targetId: string; addressHash: string }
  /** The typed code, compared once its attempt is taken (review O2: in one statement). */
  | { kind: "check_code"; targetId: string; addressHash: string; code: string }
  | { kind: "nothing" }
  | { kind: "remove_target"; targetId: string; routeIds: string[]; clearCatchAll: boolean }
  | { kind: "add_route"; localPart: string; targetId: string }
  | { kind: "remove_route"; routeId: string }

export interface PlanContext {
  now: Date
  /** The domain's MX now (read for `set` with `enabled` only). */
  mx: EmailForwardMxState | null
  hashAddress: (address: string) => string
}

const refused = (reason: EmailForwardingRefusal): ForwardingPlan => ({ kind: "refused", reason })

function planSet(
  state: ForwardingState,
  action: Extract<EmailForwardingAction, { action: "set" }>,
  context: PlanContext
): ForwardingPlan {
  if (action.enabled) {
    if (!state.senderVerified) {
      return refused("sender_not_ready")
    }
    if (state.mailboxesOn) {
      return refused("mailboxes_on")
    }
    if (context.mx === "other") {
      return refused("mx_other")
    }
    if (context.mx === "missing") {
      return refused("mx_missing")
    }
    if (context.mx !== "ours") {
      return refused("unavailable")
    }
  }
  if (action.catch_all_target_id !== null) {
    const target = state.targets.find((candidate) => candidate.id === action.catch_all_target_id)
    if (!target) {
      return refused("not_found")
    }
    if (target.status !== "verified") {
      return refused("target_unverified")
    }
  }
  return { kind: "set", enabled: action.enabled, catchAllTargetId: action.catch_all_target_id }
}

function planVerify(target: TargetState, code: string, context: PlanContext): ForwardingPlan {
  if (target.status === "verified") {
    return { kind: "nothing" }
  }
  if (target.codeAttempts >= CODE_MAX_ATTEMPTS) {
    return refused("code_attempts")
  }
  if (!target.codeHash || !target.codeExpiresAt || target.codeExpiresAt <= context.now) {
    return refused("code_expired")
  }
  return { kind: "check_code", targetId: target.id, addressHash: target.addressHash, code }
}

export function planForwarding(
  state: ForwardingState,
  action: EmailForwardingAction,
  context: PlanContext
): ForwardingPlan {
  const targetOf = (id: string) => state.targets.find((target) => target.id === id)
  switch (action.action) {
    case "set":
      return planSet(state, action, context)
    case "add_target": {
      const address = action.address.trim().toLowerCase()
      if (addressOnDomain(address, state.domain)) {
        return refused("target_on_domain")
      }
      const hash = context.hashAddress(address)
      if (state.targets.some((target) => target.addressHash === hash)) {
        return refused("target_exists")
      }
      if (state.targets.length >= EMAIL_FORWARD_MAX_TARGETS) {
        return refused("target_limit")
      }
      return { kind: "add_target", address, addressHash: hash }
    }
    case "resend_code": {
      const target = targetOf(action.target_id)
      if (!target) {
        return refused("not_found")
      }
      if (target.status === "verified") {
        return { kind: "nothing" }
      }
      if (
        target.codeSentAt &&
        context.now.getTime() - target.codeSentAt.getTime() < CODE_RESEND_MS
      ) {
        return refused("resend_wait")
      }
      return { kind: "send_code", targetId: target.id, addressHash: target.addressHash }
    }
    case "verify_target": {
      const target = targetOf(action.target_id)
      return target ? planVerify(target, action.code, context) : refused("not_found")
    }
    case "remove_target": {
      if (!targetOf(action.target_id)) {
        return refused("not_found")
      }
      return {
        kind: "remove_target",
        targetId: action.target_id,
        routeIds: state.routes
          .filter((route) => route.targetId === action.target_id)
          .map((route) => route.id),
        clearCatchAll: state.catchAllTargetId === action.target_id,
      }
    }
    case "add_route": {
      if (action.local_part === EMAIL_FORWARD_FROM_LOCAL) {
        return refused("route_reserved")
      }
      if (!targetOf(action.target_id)) {
        return refused("not_found")
      }
      if (state.routes.some((route) => route.localPart === action.local_part)) {
        return refused("route_exists")
      }
      if (state.routes.length >= EMAIL_FORWARD_MAX_ROUTES) {
        return refused("route_limit")
      }
      return { kind: "add_route", localPart: action.local_part, targetId: action.target_id }
    }
    case "remove_route":
      return state.routes.some((route) => route.id === action.route_id)
        ? { kind: "remove_route", routeId: action.route_id }
        : refused("not_found")
  }
}
