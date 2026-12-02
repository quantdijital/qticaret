import type { MedusaContainer } from "@medusajs/framework/types"
import { startRun } from "./runs"

/** How one shop's upgrade went, for a caller that moves many (F16 staged rollout). */
export interface ShopUpgradeOutcome {
  tenant_id: string
  run_id: string
  status: "succeeded" | "failed"
  /** The failed step's code; null when it went. */
  error_code: string | null
  /**
   * The new images did not come up and the old ones run again
   * (`provisioning.upgrade_rolled_back`), or a later step undid the switch.
   * The rollout stops at any failure; this says whether the shop still serves.
   */
  rolled_back: boolean
  /** How long the shop did not answer during the switch; null when it did not switch. */
  down_ms: number | null
}

/**
 * One shop moved to its target release on the control plane's images, as
 * "Sürümü yükselt" does (the `upgrade` run: checked, backed up, migrated
 * with the new image while the old runs, switched, healthy, recorded; back
 * on the old images when the new do not come up). Waits for the run's end.
 * Throws only when the run cannot open (`cp.provisioning_busy`,
 * `provisioning.tenant_status`, `cp.provisioner_unavailable`).
 */
export async function upgradeShop(
  container: MedusaContainer,
  tenantId: string,
  requestedBy: string | null = null
): Promise<ShopUpgradeOutcome> {
  const started = await startRun(container, {
    tenant_id: tenantId,
    kind: "upgrade",
    requested_by: requestedBy,
  })
  const run = await started.done
  const steps = run.steps ?? []
  const switched = steps.find((step) => step.name === "upgrade_start")
  const down = switched?.output?.["down_ms"]
  return {
    tenant_id: tenantId,
    run_id: run.id,
    status: run.status === "succeeded" ? "succeeded" : "failed",
    error_code: run.status === "succeeded" ? null : run.error_code,
    rolled_back:
      run.error_code === "provisioning.upgrade_rolled_back" || switched?.status === "compensated",
    down_ms: typeof down === "number" ? down : null,
  }
}
