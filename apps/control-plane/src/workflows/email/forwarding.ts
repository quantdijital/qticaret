import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { EmailForwardingAction, EmailForwardingRefusal } from "@qticaret/types/control-plane"
import { codeEmail } from "../../lib/email-forwarding/code-mail"
import { forwardingSetup } from "../../lib/email-forwarding/env"
import { planForwarding } from "../../lib/email-forwarding/manage"
import type { ForwardingPlan } from "../../lib/email-forwarding/manage"
import { loadForwarding, stateOf } from "../../lib/email-forwarding/store"
import { checkCode, takeCodeSend } from "../../lib/email-forwarding/code-limits"
import { CODE_TTL_MS, newCode } from "../../lib/email-forwarding/codes"
import { addressHash, codeHash, openAddress, sealAddress } from "../../lib/email-forwarding/targets"
import { mxStateOf } from "../../lib/email-forwarding/view"
import { emailSendingIn } from "../modules"
import { forwardingTenantOf, forwardingTenantStep } from "./forwarding-tenant"
import { attachToForwardingTenant } from "../../lib/email-forwarding/ses-tenant"
import { undoableStep } from "../undoable"

/**
 * One change to a shop's forwarding (docs/27 M6), from its panel through
 * `POST /tenant-api/v1/email/forwarding`: plan (`manage.ts`, the MX read
 * fresh when turning on) → the shop's identity on/off the platform's
 * forwarding tenant (`forwarding-tenant.ts`, review O5) → apply (the day's code e-mails and attempts
 * counted in one statement each, `code-limits.ts`) → the code e-mail when
 * a target is added or asks again. The code is made, kept (as its hash) and sent within its
 * own step, so it never travels between steps; a send SES refuses puts the
 * old code back, and a target added by this run is removed (compensation).
 */

export interface ForwardingChangeInput {
  tenant_id: string
  action: EmailForwardingAction
}

interface Prepared {
  tenantId: string
  shopName: string
  domain: string
  sesTenantName: string
  plan: ForwardingPlan
}

export interface ForwardingChangeResult {
  refusal: EmailForwardingRefusal | null
}

const planStep = createStep(
  "cp-email-forwarding-plan",
  async (input: ForwardingChangeInput, { container }) => {
    const setup = forwardingSetup()
    const loaded = await loadForwarding(container, input.tenant_id)
    const refused = (reason: EmailForwardingRefusal) =>
      new StepResponse<Prepared>({
        tenantId: input.tenant_id,
        shopName: "",
        domain: "",
        sesTenantName: "",
        plan: { kind: "refused", reason },
      })
    if (!setup || !loaded) {
      return refused("unavailable")
    }
    if (!loaded.sender) {
      return refused("sender_not_ready")
    }
    const sender = loaded.sender
    const now = new Date()
    const turningOn = input.action.action === "set" && input.action.enabled
    const mx = turningOn
      ? await mxStateOf(sender.domain, setup.relay.account.region, { fresh: true })
      : null
    const plan = planForwarding(stateOf(loaded, sender), input.action, {
      now,
      mx,
      hashAddress: addressHash,
    })
    if (mx !== null) {
      await saveSetting(container, input.tenant_id, { mx_state: mx, mx_checked_at: now })
    }
    return new StepResponse<Prepared>({
      tenantId: input.tenant_id,
      shopName: loaded.shopName,
      domain: sender.domain,
      sesTenantName: sender.sesTenantName,
      plan,
    })
  }
)

/** Forwarding on/off: the shop's identity on/off the forwarding tenant (review O5). */
const tenantStep = forwardingTenantStep<Prepared>("cp-email-forwarding-tenant")

type Container = Parameters<typeof emailSendingIn>[0]

async function saveSetting(
  container: Container,
  tenantId: string,
  values: {
    enabled?: boolean
    catch_all_target_id?: string | null
    mx_state?: "ours" | "missing" | "other" | "unknown"
    mx_checked_at?: Date
  }
): Promise<void> {
  const module = emailSendingIn(container)
  const [row] = await module.listEmailForwardings({ tenant_id: tenantId }, { take: 1 })
  await (row
    ? module.updateEmailForwardings({ id: row.id, ...values })
    : module.createEmailForwardings({ tenant_id: tenantId, ...values }))
}

interface Applied {
  refusal: EmailForwardingRefusal | null
  /** The target the code e-mail goes to (added now, or asking again). */
  codeFor: string | null
}

const applyStep = undoableStep(
  "cp-email-forwarding-apply",
  async (prepared: Prepared, container) => {
    const module = emailSendingIn(container)
    const { plan, tenantId } = prepared
    const done = (output: Applied, undo: string | null = null) => ({ output, undo })
    switch (plan.kind) {
      case "refused":
        return done({ refusal: plan.reason, codeFor: null })
      case "nothing":
        return done({ refusal: null, codeFor: null })
      case "set":
        await saveSetting(container, tenantId, {
          enabled: plan.enabled,
          catch_all_target_id: plan.catchAllTargetId,
        })
        return done({ refusal: null, codeFor: null })
      case "add_target": {
        const limit = await takeCodeSend(module, {
          tenantId,
          addressHash: plan.addressHash,
          now: new Date(),
        })
        if (limit) {
          return done({ refusal: limit, codeFor: null })
        }
        const row = await module.createEmailForwardTargets({
          tenant_id: tenantId,
          address_sealed: await sealAddress(tenantId, plan.address),
          address_hash: plan.addressHash,
          status: "pending",
        })
        return done({ refusal: null, codeFor: row.id }, row.id)
      }
      case "send_code": {
        const limit = await takeCodeSend(module, {
          tenantId,
          addressHash: plan.addressHash,
          now: new Date(),
        })
        return done({ refusal: limit, codeFor: limit ? null : plan.targetId })
      }
      case "check_code": {
        const check = await checkCode(module, {
          tenantId,
          targetId: plan.targetId,
          addressHash: plan.addressHash,
          typedHash: codeHash(plan.targetId, plan.code),
          now: new Date(),
        })
        if (check.kind === "refused") {
          return done({ refusal: check.reason, codeFor: null })
        }
        await module.updateEmailForwardTargets({
          id: plan.targetId,
          status: "verified",
          verified_at: new Date(),
          code_hash: null,
          code_expires_at: null,
        })
        return done({ refusal: null, codeFor: null })
      }
      case "remove_target":
        if (plan.clearCatchAll) {
          await saveSetting(container, tenantId, { catch_all_target_id: null })
        }
        if (plan.routeIds.length > 0) {
          await module.deleteEmailForwardRoutes(plan.routeIds)
        }
        await module.deleteEmailForwardTargets(plan.targetId)
        return done({ refusal: null, codeFor: null })
      case "add_route":
        await module.createEmailForwardRoutes({
          tenant_id: tenantId,
          local_part: plan.localPart,
          target_id: plan.targetId,
        })
        return done({ refusal: null, codeFor: null })
      case "remove_route":
        await module.deleteEmailForwardRoutes(plan.routeId)
        return done({ refusal: null, codeFor: null })
    }
  },
  async (createdTargetId: string | null, container) => {
    if (createdTargetId) {
      await emailSendingIn(container).deleteEmailForwardTargets(createdTargetId)
    }
  }
)

const codeStep = createStep(
  "cp-email-forwarding-code",
  async (input: { prepared: Prepared; applied: Applied }, { container }) => {
    const now = new Date()
    const targetId = input.applied.codeFor
    const setup = forwardingSetup()
    if (!targetId || !setup) {
      return new StepResponse(undefined)
    }
    const module = emailSendingIn(container)
    const [target] = await module.listEmailForwardTargets(
      { id: targetId, tenant_id: input.prepared.tenantId },
      { take: 1 }
    )
    if (!target) {
      return new StepResponse(undefined)
    }
    // The code e-mail goes from the forwarding tenant too (review O5): its identity in place first
    await attachToForwardingTenant(forwardingTenantOf(setup), input.prepared.domain)
    const previous = {
      code_hash: target.code_hash,
      code_expires_at: target.code_expires_at,
      code_sent_at: target.code_sent_at,
      code_attempts: target.code_attempts,
    }
    const code = newCode()
    await module.updateEmailForwardTargets({
      id: targetId,
      code_hash: codeHash(targetId, code),
      code_expires_at: new Date(now.getTime() + CODE_TTL_MS),
      code_sent_at: now,
      code_attempts: 0,
    })
    try {
      await setup.relay.ses.send(
        codeEmail({
          tenantName: setup.tenantName,
          configurationSet: setup.configurationSet,
          tenantId: input.prepared.tenantId,
          shopName: input.prepared.shopName,
          domain: input.prepared.domain,
          to: await openAddress(input.prepared.tenantId, target.address_sealed),
          code,
        })
      )
    } catch (error) {
      // The code that never left is not kept; a target added by this run goes (compensation)
      await module.updateEmailForwardTargets({ id: targetId, ...previous })
      throw error
    }
    return new StepResponse(undefined)
  }
)

export const emailForwardingChangeWorkflow = createWorkflow(
  { name: "cp-email-forwarding-change", store: false },
  (input: WorkflowData<ForwardingChangeInput>) => {
    const planned = planStep(input)
    const prepared = tenantStep(planned)
    const applied = applyStep(prepared)
    codeStep({ prepared, applied })
    return new WorkflowResponse(applied)
  }
)
