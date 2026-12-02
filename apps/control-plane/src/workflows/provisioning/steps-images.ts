import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ProvisioningError } from "../../lib/provisioning/provisioner"
import type {
  ImageControl,
  ImageRef,
  ProvisionTarget,
  ShopImages,
} from "../../lib/provisioning/provisioner"
import { provisioner } from "../../lib/provisioning/provider"
import { provisioningIn } from "../modules"
import { codeOf, provisionStep } from "./step"
import { contextOf } from "./target"

/**
 * F16 (adr/0091 §5): a Docker shop's images. What it runs is recorded
 * after every start (`record_images`); an upgrade switches it to the
 * configured images and keeps the old ones as `previous`; a rollback
 * switches it back to those.
 *
 * The rule a switch back rests on: migrations are backward compatible
 * (expand/contract, docs/10 "Veritabanı migration'ları"), so the previous
 * images run on the database the new ones migrated. Nothing here ever
 * restores the database: a data problem is the restore runbook's
 * (docs/runbooks/yedek-ve-geri-yukleme.md), by hand.
 */

/** `sha256:` and the first 12 hex: how an image id is shown. */
export const shortId = (id: string): string => id.replace(/^sha256:/, "").slice(0, 12)

export const sameImages = (a: ShopImages, b: ShopImages | null | undefined): boolean =>
  !!b && a.backend.id === b.backend.id && a.storefront.id === b.storefront.id

export const imagesOnly = (images: ShopImages): ShopImages => ({
  backend: images.backend,
  storefront: images.storefront,
})

export function controlOf(): ImageControl | null {
  return provisioner().images ?? null
}

const HEARTBEAT_MS = 60_000

/**
 * A long act (a pull, a migration, a switch and its way back) keeps its
 * run alive (review L4), so no second run of the shop opens beside it.
 */
export async function beating<T>(
  container: Pick<MedusaContainer, "resolve">,
  runId: string,
  work: () => Promise<T>
): Promise<T> {
  const beat = setInterval(() => {
    void provisioningIn(container)
      .heartbeat(runId)
      .catch(() => undefined)
  }, HEARTBEAT_MS)
  try {
    return await work()
  } finally {
    clearInterval(beat)
  }
}

/** A compensation's switch back, its failure logged before it is thrown (review I2). */
export async function switchBack(
  container: Pick<MedusaContainer, "resolve">,
  runId: string,
  target: ProvisionTarget,
  back: ShopImages
): Promise<void> {
  try {
    await controlOf()?.switchTo(target, back)
  } catch (error) {
    warn(container, "cp.images_switch_back_failed", { run_id: runId, cause: codeOf(error) })
    throw error
  }
}

export function warn(container: Pick<MedusaContainer, "resolve">, event: string, fields: object) {
  container.resolve(ContainerRegistrationKeys.LOGGER).warn(`${event} ${JSON.stringify(fields)}`)
}

/**
 * The shop switched to `to`; on failure switched back to `back` (when
 * there is one) and refused with `codes.reverted` (back up on `back`) or
 * `codes.failed` (nothing of it runs). The first failure's code is logged.
 */
export async function switchOrRevert(
  container: Pick<MedusaContainer, "resolve">,
  runId: string,
  target: ProvisionTarget,
  to: ShopImages,
  back: ShopImages | null,
  codes: { reverted: string; failed: string }
): Promise<{ down_ms: number }> {
  const control = controlOf()
  if (!control) {
    throw new ProvisioningError("provisioning.images_unsupported")
  }
  try {
    return await beating(container, runId, () => control.switchTo(target, to))
  } catch (error) {
    const cause = codeOf(error)
    if (!back) {
      warn(container, "cp.images_switch_failed", { run_id: runId, cause, reverted: false })
      throw new ProvisioningError(codes.failed)
    }
    try {
      await beating(container, runId, () => control.switchTo(target, back))
    } catch (again) {
      warn(container, "cp.images_switch_failed", {
        run_id: runId,
        cause,
        revert: codeOf(again),
        reverted: false,
      })
      throw new ProvisioningError(codes.failed)
    }
    warn(container, "cp.images_switch_failed", { run_id: runId, cause, reverted: true })
    throw new ProvisioningError(codes.reverted)
  }
}

/**
 * The upgrade's migrations with the NEW backend image (the configured
 * one), in a one-off command container on the direct connection, while
 * the shop's old processes keep running (an image provisioner; local
 * stopped it first, `upgrade_stop`). A failure leaves them running.
 */
export const upgradeMigrateStep = provisionStep("upgrade_migrate", async (input, container) => {
  const { target } = await contextOf(container, input.tenant_id)
  const control = controlOf()
  const to = control ? imagesOnly(await control.configured()) : null
  const result = await provisioner().runTenantCommand(to ? { ...target, images: to } : target, {
    name: "migrate",
  })
  if (!result.ok) {
    throw new ProvisioningError(
      result.timed_out ? "provisioning.migrate_timeout" : "provisioning.migrate_failed"
    )
  }
  return {
    status: "succeeded",
    created: false,
    output: {
      duration_ms: result.duration_ms,
      ...(to ? { backend_id: shortId(to.backend.id) } : {}),
    },
  }
})

/** A by-id container says only its id: the reference it was recorded or configured under. */
function refOf(image: ImageRef, known: readonly ImageRef[]): ImageRef {
  const named = known.find((each) => each.id === image.id && !each.ref.startsWith("sha256:"))
  return named ? { ref: named.ref, id: image.id } : image
}

/**
 * What the shop's containers run, recorded (models/shop-image.ts): its
 * first record, the same again, an upgrade (the old kept as `previous`)
 * or a rollback. Skipped where shops are no images (local). After a setup
 * or a start a failure only warns (`provisioning.images_not_recorded`:
 * the shop runs, the next start records it); after an upgrade or a
 * rollback it fails, so the switch is undone and the record stays true.
 */
export const recordImagesStep = provisionStep("record_images", async (input, container) => {
  const control = controlOf()
  if (!control) {
    return { status: "skipped", created: false }
  }
  const run = await provisioningIn(container).runOf(input.tenant_id, input.run_id)
  try {
    return await recordImages(container, control, input.tenant_id, input.run_id)
  } catch (error) {
    if (run.kind === "upgrade" || run.kind === "rollback") {
      throw error
    }
    return {
      status: "succeeded",
      created: false,
      warning: "provisioning.images_not_recorded",
      output: { cause: codeOf(error) },
    }
  }
})

async function recordImages(
  container: Pick<MedusaContainer, "resolve">,
  control: ImageControl,
  tenantId: string,
  runId: string
) {
  const { target } = await contextOf(container, tenantId)
  const running = await control.running(target)
  if (!running) {
    throw new ProvisioningError("provisioning.shop_not_running")
  }
  const resolved = await control.resolve(running)
  const recorded = await provisioningIn(container).imagesOf(target.tenant_id)
  const configured = await control.configured().catch(() => null)
  const known = [recorded?.current, recorded?.previous, configured].flatMap((each) =>
    each ? [each.backend, each.storefront] : []
  )
  const { change, images } = await provisioningIn(container).recordImages({
    tenant_id: target.tenant_id,
    run_id: runId,
    running: {
      backend: refOf(running.backend, known),
      storefront: refOf(running.storefront, known),
      version: resolved.release?.version ?? null,
      commit: resolved.release?.commit ?? null,
    },
  })
  if (change === "rolled_back") {
    // Review L2: a shop on an older release than its target is said, not left silent
    warn(container, "cp.shop_rolled_back", {
      tenant_id: tenantId,
      run_id: runId,
      version: images.current.version,
    })
  }
  return {
    status: "succeeded" as const,
    created: false,
    output: {
      change,
      version: images.current.version,
      backend_id: shortId(images.current.backend.id),
      storefront_id: shortId(images.current.storefront.id),
    },
  }
}
