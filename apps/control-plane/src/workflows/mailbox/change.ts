import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { MAILBOX_HARD_MAX } from "@qticaret/types/control-plane"
import type { MailboxAction, MailboxMxState, MailboxRefusal } from "@qticaret/types/control-plane"
import { mailboxSetup } from "../../lib/mailbox/env"
import { planMailbox } from "../../lib/mailbox/manage"
import type { MailboxPlan } from "../../lib/mailbox/manage"
import { readMailboxMx } from "../../lib/mailbox/mx"
import { openPassword } from "../../lib/mailbox/secret"
import { loadMailboxes } from "../../lib/mailbox/store"
import { mailboxIn } from "../modules"
import { undoableStep } from "../undoable"

/**
 * One change to a shop's mailboxes (docs/27 M7), from its panel through
 * `POST /tenant-api/v1/email/mailboxes`: plan (`manage.ts`; the MX read
 * fresh when turning on or checking) → reserve our row (a domain, a
 * mailbox's place under the lock, a request) → the provider's call →
 * settle our rows. A provider call that fails throws: the reserved row
 * is taken back, and a later failure takes the provider's change back
 * too (compensation: the domain or the mailbox removed again). A
 * password's change and a mailbox's removal cannot be undone at the
 * provider: they are the last outside call of their run.
 *
 * The password arrives sealed (`secret.ts`) and is opened only inside the
 * provider's step, never kept, never logged.
 */

export interface MailboxChangeInput {
  tenant_id: string
  /** The change; a password in it is always null here (it travels sealed). */
  action: MailboxAction
  sealed_password: string | null
}

interface Prepared {
  tenantId: string
  plan: MailboxPlan
  mx: MailboxMxState | null
}

interface Reserved {
  refusal: MailboxRefusal | null
  accountId: string | null
  domainRowId: string | null
}

export interface MailboxChangeResult {
  refusal: MailboxRefusal | null
}

const planStep = createStep("cp-mailbox-plan", async (input: MailboxChangeInput, { container }) => {
  const setup = mailboxSetup()
  if (!setup) {
    return new StepResponse<Prepared>({
      tenantId: input.tenant_id,
      plan: { kind: "refused", reason: "unavailable" },
      mx: null,
    })
  }
  const loaded = await loadMailboxes(container, input.tenant_id)
  const domain = loaded.state.enabled?.domain ?? loaded.state.domain
  const readsMx = input.action.action === "enable" || input.action.action === "check"
  const mx = readsMx && domain ? await readMailboxMx(domain, setup.provider.mxHosts()) : null
  return new StepResponse<Prepared>({
    tenantId: input.tenant_id,
    plan: planMailbox(loaded.state, input.action, { mx }),
    mx,
  })
})

type ReserveUndo = { kind: "none" } | { kind: "domain" | "account" | "order"; id: string }

const reserveStep = undoableStep(
  "cp-mailbox-reserve",
  async (prepared: Prepared, container): Promise<{ output: Reserved; undo: ReserveUndo }> => {
    const mailboxes = mailboxIn(container)
    const setup = mailboxSetup()
    const plan = prepared.plan
    const none: Reserved = { refusal: null, accountId: null, domainRowId: null }
    const now = new Date()
    if (plan.kind === "refused") {
      return { output: { ...none, refusal: plan.reason }, undo: { kind: "none" } }
    }
    if (plan.kind === "enable" && setup) {
      const row = await mailboxes.createMailboxDomains({
        tenant_id: prepared.tenantId,
        domain: plan.domain,
        provider: setup.provider.kind,
        mx_state: prepared.mx ?? "unknown",
        mx_checked_at: now,
      })
      return {
        output: { ...none, domainRowId: row.id },
        undo: { kind: "domain", id: row.id },
      }
    }
    if (plan.kind === "create" && setup) {
      const reservation = await mailboxes.reserveMailbox({
        tenantId: prepared.tenantId,
        domainId: plan.domainId,
        domain: plan.domain,
        localPart: plan.localPart,
        allowance: plan.allowance,
        quotaMb: setup.quotaMb,
        sendsPerHour: setup.sendsPerHour,
        now,
      })
      if (reservation.kind !== "reserved") {
        const reason: MailboxRefusal = reservation.kind === "limit" ? "limit_reached" : "taken"
        return { output: { ...none, refusal: reason }, undo: { kind: "none" } }
      }
      return {
        output: { ...none, accountId: reservation.id },
        undo: { kind: "account", id: reservation.id },
      }
    }
    if (plan.kind === "order" && setup) {
      const order = await mailboxes.requestOrder({
        tenantId: prepared.tenantId,
        count: plan.count,
        unitPrice: setup.extraPrice,
        requestedBy: plan.requestedBy,
        now,
      })
      return order
        ? { output: none, undo: { kind: "order", id: order.id } }
        : { output: { ...none, refusal: "order_pending" }, undo: { kind: "none" } }
    }
    return { output: none, undo: { kind: "none" } }
  },
  async (undo: ReserveUndo, container) => {
    const mailboxes = mailboxIn(container)
    if (undo.kind === "domain") {
      await mailboxes.deleteMailboxDomains(undo.id)
    } else if (undo.kind === "account") {
      await mailboxes.deleteMailboxAccounts(undo.id)
    } else if (undo.kind === "order") {
      await mailboxes.deleteMailboxOrders(undo.id)
    }
  }
)

type ProviderUndo =
  | { kind: "none" }
  | { kind: "remove_domain"; domain: string }
  | { kind: "add_domain"; domain: string }
  | { kind: "remove_mailbox"; address: string }

const providerStep = createStep(
  "cp-mailbox-provider",
  async (input: { prepared: Prepared; reserved: Reserved; sealed: string | null }) => {
    const setup = mailboxSetup()
    const { plan, tenantId } = input.prepared
    const sealed = input.sealed
    const none = new StepResponse<undefined, ProviderUndo>(undefined, { kind: "none" })
    if (!setup || input.reserved.refusal) {
      return none
    }
    const provider = setup.provider
    const limits = { quotaMb: setup.quotaMb, sendsPerHour: setup.sendsPerHour }
    switch (plan.kind) {
      case "enable":
        await provider.addDomain({ domain: plan.domain, maxMailboxes: MAILBOX_HARD_MAX, ...limits })
        return new StepResponse<undefined, ProviderUndo>(undefined, {
          kind: "remove_domain",
          domain: plan.domain,
        })
      case "disable":
        await provider.removeDomain(plan.domain)
        return new StepResponse<undefined, ProviderUndo>(undefined, {
          kind: "add_domain",
          domain: plan.domain,
        })
      case "create": {
        const address = `${plan.localPart}@${plan.domain}`
        if (!sealed) {
          throw new Error("cp.mailbox_password_missing")
        }
        await provider.createMailbox({
          localPart: plan.localPart,
          domain: plan.domain,
          name: plan.name,
          password: await openPassword(tenantId, plan.localPart, sealed),
          ...limits,
        })
        return new StepResponse<undefined, ProviderUndo>(undefined, {
          kind: "remove_mailbox",
          address,
        })
      }
      case "reset_password": {
        if (!sealed) {
          throw new Error("cp.mailbox_password_missing")
        }
        await provider.setPassword(
          plan.address,
          await openPassword(tenantId, plan.accountId, sealed)
        )
        return none
      }
      case "delete":
        await provider.deleteMailbox(plan.address)
        return none
      // Ours alone (the MX read, a request) or nothing to do
      case "check":
      case "order":
      case "nothing":
      case "refused":
        return none
    }
  },
  async (undo) => {
    const setup = mailboxSetup()
    if (!setup || !undo) {
      return
    }
    const limits = { quotaMb: setup.quotaMb, sendsPerHour: setup.sendsPerHour }
    if (undo.kind === "remove_domain") {
      await setup.provider.removeDomain(undo.domain)
    } else if (undo.kind === "add_domain") {
      await setup.provider.addDomain({
        domain: undo.domain,
        maxMailboxes: MAILBOX_HARD_MAX,
        ...limits,
      })
    } else if (undo.kind === "remove_mailbox") {
      await setup.provider.deleteMailbox(undo.address)
    }
  }
)

const settleStep = createStep(
  "cp-mailbox-settle",
  async (input: { prepared: Prepared; reserved: Reserved }, { container }) => {
    const mailboxes = mailboxIn(container)
    const { plan, mx } = input.prepared
    if (input.reserved.refusal) {
      return new StepResponse<MailboxChangeResult>({ refusal: input.reserved.refusal })
    }
    switch (plan.kind) {
      case "refused":
        return new StepResponse<MailboxChangeResult>({ refusal: plan.reason })
      case "check":
        await mailboxes.updateMailboxDomains({
          id: plan.domainId,
          mx_state: mx ?? "unknown",
          mx_checked_at: new Date(),
        })
        break
      case "create":
        if (input.reserved.accountId) {
          await mailboxes.updateMailboxAccounts({ id: input.reserved.accountId, status: "active" })
        }
        break
      case "delete":
        await mailboxes.deleteMailboxAccounts(plan.accountId)
        break
      case "disable":
        await mailboxes.deleteMailboxDomains(plan.domainId)
        break
      // Kept when reserved (a domain, a request), changed at the provider, or nothing
      case "enable":
      case "order":
      case "reset_password":
      case "nothing":
        break
    }
    return new StepResponse<MailboxChangeResult>({ refusal: null })
  }
)

export const mailboxChangeWorkflow = createWorkflow(
  { name: "cp-mailbox-change", store: false },
  (input: WorkflowData<MailboxChangeInput>) => {
    const prepared = planStep(input)
    const reserved = reserveStep(prepared)
    providerStep({ prepared, reserved, sealed: input.sealed_password })
    const result = settleStep({ prepared, reserved })
    return new WorkflowResponse(result)
  }
)
