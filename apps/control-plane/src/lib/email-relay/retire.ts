import { teardownSender } from "./provision"
import type { SesAccount, SesApi } from "./ses-api"

/**
 * A shop's SES sender taken down when its setup is removed or its data is
 * deleted for good (F16.11, docs/27 M1): the associations, the domain
 * identity and the tenant, best effort. Each SES call is idempotent (the
 * real client takes "not found" as done), so running it again after a
 * partial failure finishes the rest. Our record goes only when SES's side
 * is all gone; otherwise it is kept so a later run (or a person) can
 * finish, and the steps that failed are named (never an address).
 *
 * A closing alone does not tear it down: a closed shop may be reopened,
 * and new DKIM tokens would mean new DNS records for its owner. While it
 * is suspended, closing or closed the relay refuses its e-mail
 * (`RELAY_SERVES`) and its signing keys are retired at close.
 */

export interface RetiredSender {
  domain: string
  sesTenantName: string
}

export type RetireOutcome =
  { kind: "none" } | { kind: "retired" } | { kind: "kept"; failed: string[] }

export interface RetireDeps {
  /** The relay's SES, or null when the relay is off here (nothing can be undone). */
  ses: { api: SesApi; account: SesAccount } | null
  sender: RetiredSender | null
  /** Our record of the sender and its suppressions and messages, gone. */
  forget: () => Promise<void>
}

export async function retireSender(deps: RetireDeps): Promise<RetireOutcome> {
  if (!deps.sender) {
    return { kind: "none" }
  }
  if (!deps.ses) {
    return { kind: "kept", failed: ["relay_off"] }
  }
  const failed: string[] = []
  await teardownSender(
    deps.ses.api,
    deps.ses.account,
    { tenantName: deps.sender.sesTenantName, domain: deps.sender.domain },
    (step) => {
      failed.push(step)
    }
  )
  if (failed.length > 0) {
    return { kind: "kept", failed }
  }
  await deps.forget()
  return { kind: "retired" }
}

/** Whether an AWS SDK error says the resource is not there (a delete that has nothing left to do). */
export function isNotFound(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name
  return name === "NotFoundException"
}

/** A delete that takes "not found" as done, so a teardown can run again. */
export async function ignoreMissing(run: () => Promise<unknown>): Promise<void> {
  try {
    await run()
  } catch (error) {
    if (!isNotFound(error)) {
      throw error
    }
  }
}
