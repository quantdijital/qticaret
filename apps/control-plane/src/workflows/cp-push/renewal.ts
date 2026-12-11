import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { endpointHashOf } from "../../lib/cp-push/seal"
import type { CpPushDeviceRow } from "../../modules/cp-push/service"
import { cpPushIn } from "../modules"

type Owned = Pick<CpPushDeviceRow, "id" | "user_id"> | null

/**
 * A service worker's renewal (`pushsubscriptionchange`, security review L3
 * of the shop panel's PR): the push service replaced this browser's
 * subscription and the worker saves the new one with the session it finds.
 * Taken only for the caller's own device: the old subscription's row is
 * theirs (it is replaced), or, with no row for it, the new subscription's
 * row already is (saved again). Anything else is refused: a worker on a
 * browser another member signed in on last must not carry one member's
 * device over to another.
 */
export function renewalDecision(
  old: Owned,
  current: Owned,
  userId: string
): { allowed: true; replaces_id: string | null } | { allowed: false } {
  if (old) {
    return old.user_id === userId ? { allowed: true, replaces_id: old.id } : { allowed: false }
  }
  return current?.user_id === userId ? { allowed: true, replaces_id: null } : { allowed: false }
}

/** The renewal checked against the rows; the row it replaces, or refused (`cp.push_renewal_refused`). */
export async function checkRenewal(
  container: Pick<MedusaContainer, "resolve">,
  userId: string,
  endpoint: string,
  oldEndpoint: string | null
): Promise<string | null> {
  const service = cpPushIn(container)
  const old = oldEndpoint ? await service.deviceByHash(endpointHashOf(oldEndpoint)) : null
  const current = old ? null : await service.deviceByHash(endpointHashOf(endpoint))
  const decision = renewalDecision(old, current, userId)
  if (!decision.allowed) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "cp.push_renewal_refused")
  }
  return decision.replaces_id
}
