import { ProvisioningError } from "../../lib/provisioning/provisioner"
import type { ProvisionTarget, ShopImages } from "../../lib/provisioning/provisioner"
import { provisioner } from "../../lib/provisioning/provider"
import { provisioningIn } from "../modules"
import { beating, controlOf, sameImages, shortId, switchBack, switchOrRevert } from "./steps-images"
import { provisionStep } from "./step"
import { contextOf } from "./target"

/**
 * F16 "Önceki imaja dön" (adr/0091 §5): the shop back on the images it ran
 * before its last upgrade. Images only: the database stays as the newer
 * release migrated it, which the older code reads by the expand/contract
 * rule (docs/10). No backup is taken (nothing of the data is touched)
 * and nothing is restored; a data problem is the restore runbook's.
 */

async function previousOf(tenantId: string, container: Parameters<typeof provisioningIn>[0]) {
  const recorded = await provisioningIn(container).imagesOf(tenantId)
  if (!recorded?.previous) {
    throw new ProvisioningError("provisioning.no_previous_images")
  }
  return {
    backend: recorded.previous.backend,
    storefront: recorded.previous.storefront,
    version: recorded.previous.version,
  }
}

const LIFE = ["create", "start", "stop", "upgrade", "rollback", "close"]

/**
 * 1. There is a previous release, its images are on this host (or pulled
 * by digest), and the shop was not stopped on purpose (review L1: as an
 * upgrade, an image action never brings up a shop someone stopped; a shop
 * a failed upgrade or a crash left down may be rolled back).
 */
export const rollbackCheckStep = provisionStep("rollback_check", async (input, container) => {
  const control = controlOf()
  if (!control) {
    throw new ProvisioningError("provisioning.images_unsupported")
  }
  const previous = await previousOf(input.tenant_id, container)
  const { target } = await contextOf(container, input.tenant_id)
  if (!(await provisioner().probe(target)).running) {
    const last = (await provisioningIn(container).runsOf(input.tenant_id)).find(
      (run) => run.status === "succeeded" && LIFE.includes(run.kind)
    )
    if (last && (last.kind === "stop" || last.kind === "close")) {
      throw new ProvisioningError("provisioning.shop_not_running")
    }
  }
  await beating(container, input.run_id, () => control.resolve(previous))
  return {
    status: "succeeded",
    created: false,
    output: { to: previous.version, backend_id: shortId(previous.backend.id) },
  }
})

/**
 * 2. Switched to the previous images; running on them already (a retry):
 * skipped. A failed switch puts back what ran (`provisioning.rollback_reverted`)
 * or, when nothing ran or that fails too, `provisioning.rollback_failed`.
 * Undone (a later step failed): back on what ran before.
 */
export const rollbackSwitchStep = provisionStep<{ target: ProvisionTarget; back: ShopImages }>(
  "rollback_switch",
  async (input, container) => {
    const control = controlOf()
    if (!control) {
      throw new ProvisioningError("provisioning.images_unsupported")
    }
    const { target } = await contextOf(container, input.tenant_id)
    const previous = await previousOf(input.tenant_id, container)
    const running = await control.running(target)
    const to = { backend: previous.backend, storefront: previous.storefront }
    if (sameImages(to, running)) {
      return { status: "skipped", created: false, output: { already: true } }
    }
    const { down_ms } = await switchOrRevert(container, input.run_id, target, to, running, {
      reverted: "provisioning.rollback_reverted",
      failed: "provisioning.rollback_failed",
    })
    return {
      status: "succeeded",
      created: running !== null,
      output: { down_ms, to: previous.version, backend_id: shortId(to.backend.id) },
      ...(running ? { undo: { target, back: running } } : {}),
    }
  },
  async (undo, back, container) => {
    await switchBack(container, back.run_id, undo.target, undo.back)
  }
)
