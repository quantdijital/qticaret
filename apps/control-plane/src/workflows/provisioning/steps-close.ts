import type { MedusaContainer } from "@medusajs/framework/types"
import { reissuePlanDocuments } from "../../lib/fleet/reissue"
import { ProvisioningError } from "../../lib/provisioning/provisioner"
import type { ProvisionTarget } from "../../lib/provisioning/provisioner"
import { provisioner } from "../../lib/provisioning/provider"
import { purgeProblem, removalProblem, retainUntil } from "../../lib/tenants/closure"
import { closureEvidence } from "../../lib/tenants/closure-evidence"
import { provisioningIn, tenantsIn } from "../modules"
import { provisionStep } from "./step"
import { contextOf } from "./target"

type Container = Pick<MedusaContainer, "resolve">

/**
 * F16.11: a shop closed, a setup that never went live removed, a closed
 * shop's data deleted for good. Nothing here is undone: the final backup
 * comes first and harms nothing; what is deleted is deleted only after
 * the run checked again, at its start, that it may be (the route checked
 * before, the status could have moved since).
 */

/** The shop's target, or null when the setup never got a port (nothing was made). */
async function targetOf(container: Container, tenantId: string): Promise<ProvisionTarget | null> {
  try {
    return (await contextOf(container, tenantId)).target
  } catch (error) {
    if (error instanceof ProvisioningError && error.code === "provisioning.no_port") {
      return null
    }
    throw error
  }
}

const actorOf = async (container: Container, input: { tenant_id: string; run_id: string }) =>
  (await provisioningIn(container).runOf(input.tenant_id, input.run_id)).requested_by ?? "system"

/** "Mağazayı kapat" 2: the shop's processes stopped (its database and files stay). */
export const closeStopStep = provisionStep("close_stop", async (input, container) => {
  const { tenant, target } = await contextOf(container, input.tenant_id)
  if (tenant.status !== "closing") {
    throw new ProvisioningError("provisioning.tenant_status")
  }
  if (!(await provisioner().probe(target)).running) {
    return { status: "skipped", created: false, output: { running: false } }
  }
  await provisioner().stop(target)
  return { status: "succeeded", created: false, output: { running: false } }
})

/**
 * "Mağazayı kapat" 3: `closing` → `closed`, with when its data may be
 * deleted (its window from its past, frozen now: the reports that tell
 * are kept only 90 days). Its document says so; the shop is stopped, so
 * it is not pushed (a reopening issues a new one).
 */
export const closeFinishStep = provisionStep("close_finish", async (input, container) => {
  const tenants = tenantsIn(container)
  const evidence = await closureEvidence(container, input.tenant_id)
  const closedAt = new Date()
  const until = retainUntil(closedAt, evidence)
  // Review L1: the dates first, while it is still `closing`: a failure between the two
  // writes leaves it `closing` with them, and running the closing again finishes it
  await tenants.updateTenants({
    id: input.tenant_id,
    closed_at: closedAt,
    retain_until: until,
    purged_at: null,
  })
  await tenants.changeStatus(input.tenant_id, "closed", {
    reason_code: "closed",
    actor: await actorOf(container, input),
    from: ["closing"],
  })
  await reissuePlanDocuments(container, [input.tenant_id], { push: false })
  return {
    status: "succeeded",
    created: false,
    output: {
      status: "closed",
      retain_until: until.toISOString(),
      had_orders: evidence.had_orders,
    },
  }
})

/**
 * "Kurulumu kaldır" and "Kalıcı sil" 1: checked again now, by the run's
 * kind. A removal: a shop still being set up that never went live nor
 * reported an order. A deletion: a closed shop past its window.
 */
export const removeCheckStep = provisionStep("remove_check", async (input, container) => {
  const tenants = tenantsIn(container)
  const tenant = await tenants.tenantOf(input.tenant_id)
  const { kind } = await provisioningIn(container).runOf(input.tenant_id, input.run_id)
  let problem =
    kind === "remove"
      ? removalProblem(tenant, await closureEvidence(container, input.tenant_id))
      : purgeProblem(tenant, new Date())
  // A deletion that stopped half way runs again (the route allows it after a failed one)
  if (problem === "cp.tenant_purged") {
    problem = null
  }
  if (problem) {
    throw new ProvisioningError(problem)
  }
  // Review H1: marked before anything is deleted, so no reopening lands on a half-deleted shop
  if (kind === "purge" && !tenant.purged_at) {
    await tenants.updateTenants({ id: input.tenant_id, purged_at: new Date() })
  }
  return { status: "succeeded", created: false, output: { kind } }
})

/** Review H1: each destructive step checks the shop is still one a removal may touch. */
async function stillRemovable(container: Container, tenantId: string): Promise<void> {
  const { status } = await tenantsIn(container).tenantOf(tenantId)
  if (status !== "provisioning" && status !== "closed") {
    throw new ProvisioningError("provisioning.tenant_status")
  }
}

/** 2. Its processes stopped, if it has any. */
export const removeStopStep = provisionStep("remove_stop", async (input, container) => {
  const target = await targetOf(container, input.tenant_id)
  if (!target || !(await provisioner().probe(target)).running) {
    return { status: "skipped", created: false, output: { running: false } }
  }
  await provisioner().stop(target)
  return { status: "succeeded", created: false, output: { running: false } }
})

/** 3. Its database and role dropped (only this shop's: the provisioner refuses another's). */
export const removeDatabaseStep = provisionStep("remove_database", async (input, container) => {
  await stillRemovable(container, input.tenant_id)
  const target = await targetOf(container, input.tenant_id)
  if (!target) {
    return { status: "skipped", created: false, output: { database: false } }
  }
  await provisioner().dropDatabase(target)
  return { status: "succeeded", created: false, output: { database: false } }
})

/** 4. Its secrets' store with its own files (uploads, logs), and its backups. */
export const removeFilesStep = provisionStep("remove_files", async (input, container) => {
  await stillRemovable(container, input.tenant_id)
  const target = await targetOf(container, input.tenant_id)
  if (!target) {
    return { status: "skipped", created: false, output: { files: false } }
  }
  await provisioner().removeRuntimeSecrets(target)
  await provisioner().removeBackups(target)
  return { status: "succeeded", created: false, output: { files: false, backups: false } }
})
