import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { SUPPORT_AUTHOR_NAME_MAX } from "@qticaret/types/control-plane"
import type { SupportAuthor, SupportListResponse } from "@qticaret/types/control-plane"
import { listSupportRequests } from "../control-plane/support-desk"
import type { SupportDeskResult } from "../control-plane/support-desk"
import { ConflictError, RetryableError, ValidationError } from "../errors"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The shop's side of the support desk (adr/0061 Ek "Destek talepleri"):
 * the control plane's answers turned into the panel's, and who writes.
 */

/** A result's value, or the error the panel shows by its key. */
export function unwrap<T>(result: SupportDeskResult<T>): T {
  switch (result.kind) {
    case "ok":
      return result.value
    case "unmanaged":
      throw new ConflictError("support.unmanaged")
    case "refused":
      if (result.key === "support.request_unknown") {
        throw new MedusaError(MedusaError.Types.NOT_FOUND, "support.request_unknown")
      }
      if (result.key === "support.invalid") {
        throw new ValidationError("support.invalid")
      }
      throw new ConflictError(result.key)
    case "unavailable":
      throw new RetryableError("support.unavailable")
  }
}

export type SupportListView = SupportListResponse & {
  /** `unmanaged`: no control plane (the panel says the shop is not connected); `unavailable`: try again. */
  connection: "ok" | "unmanaged" | "unavailable"
}

/** The list the panel draws, whatever the control plane's state: never an error. */
export async function supportListView(): Promise<SupportListView> {
  const result = await listSupportRequests()
  if (result.kind === "ok") {
    return { connection: "ok", ...result.value }
  }
  return {
    connection: result.kind === "unmanaged" ? "unmanaged" : "unavailable",
    requests: [],
    unread_total: 0,
  }
}

// Control and invisible format characters out, one line, the contract's bound
const plainLine = (value: string): string =>
  value
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SUPPORT_AUTHOR_NAME_MAX)

/**
 * The signed-in user as the platform's staff see them: their id and name;
 * never their login address (security review L4: no e-mail is kept on the
 * control plane for a user who set no name).
 */
export async function authorOf(container: Container, userId: string): Promise<SupportAuthor> {
  const [user] = await container
    .resolve(Modules.USER)
    .listUsers({ id: userId }, { select: ["first_name", "last_name"], take: 1 })
  const name =
    plainLine([user?.first_name, user?.last_name].filter(Boolean).join(" ")) || "Mağaza sahibi"
  return { id: userId, name }
}
