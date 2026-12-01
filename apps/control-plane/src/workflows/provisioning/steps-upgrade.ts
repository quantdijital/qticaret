import { controlPlaneVersion } from "../../lib/fleet/control-plane-release"
import { compareVersions, sameRelease } from "../../lib/fleet/releases"
import { ProvisioningError } from "../../lib/provisioning/provisioner"
import type { ProvisionTarget, ShopImages } from "../../lib/provisioning/provisioner"
import { provisioner } from "../../lib/provisioning/provider"
import { fleetIn, provisioningIn } from "../modules"
import {
  controlOf,
  imagesOnly,
  sameImages,
  shortId,
  switchBack,
  switchOrRevert,
} from "./steps-images"
import { provisionStep } from "./step"
import { contextOf } from "./target"

const HEARTBEAT_MS = 60_000

/**
 * A shop's backup and its move to its target release (audit 3.1, 3.2).
 * The backup is the platform's tool (`infra/backup/backup.sh`, through the
 * provisioner); its summary is the step's output, so the shop's latest
 * backup is read from its runs (no copy elsewhere).
 */

/** "Şimdi yedekle", and the upgrade's first act: never undone (a backup harms nothing). */
export const backupStep = provisionStep("backup", async (input, container) => {
  const { target } = await contextOf(container, input.tenant_id)
  // Review M1: a long backup keeps its run alive, so no second run opens beside it
  const beat = setInterval(() => {
    void provisioningIn(container)
      .heartbeat(input.run_id)
      .catch(() => undefined)
  }, HEARTBEAT_MS)
  let taken
  try {
    taken = await provisioner().backup(target)
  } finally {
    clearInterval(beat)
  }
  return {
    status: "succeeded",
    created: false,
    output: {
      manifest: taken.manifest,
      taken_at: taken.taken_at,
      seconds: taken.seconds,
      bytes: taken.bytes,
      dump_sha256: taken.dump_sha256,
      files: taken.files,
    },
  }
})

/**
 * 1. Whether the shop may move to its target (audit 3.1):
 *
 * - it has one (`provisioning.no_target_release`)
 * - the target is not newer than the control plane (adr/0061 Ek C21: the
 *   control plane first, then the shops: an older control plane refuses
 *   a newer shop's report). The other direction (C16/C20: the shops first,
 *   then the control plane) is the control plane's own deploy gate (F16,
 *   audit 4.8): upgrading a shop is always that order's first half.
 * - this provisioner can start the shop on it (local: the compiled
 *   backend's stamp is the target; `provisioning.release_not_built`)
 * - the shop runs (`provisioning.shop_not_running`): one stopped on
 *   purpose is started by hand, never by an upgrade; and answers its
 *   `/health` (`provisioning.shop_unhealthy`): a sick shop is not upgraded
 *   blind (its trouble would read as the new release's)
 * - F16, an image provisioner: the configured images are on this host (a
 *   digest-pinned one is pulled; `provisioning.image_missing`) and the
 *   backend image's labels are the target. All before the backup.
 */
export const releaseStep = provisionStep("release", async (input, container) => {
  const { target } = await contextOf(container, input.tenant_id)
  const fleet = fleetIn(container)
  const [targets, reports] = await Promise.all([
    fleet.targetsOf([target.tenant_id]),
    fleet.latestReports([target.tenant_id]),
  ])
  const wanted = targets.get(target.tenant_id)?.release ?? null
  if (!wanted) {
    throw new ProvisioningError("provisioning.no_target_release")
  }
  const own = controlPlaneVersion()
  if (own === null) {
    throw new ProvisioningError("provisioning.control_plane_release_unknown")
  }
  if (compareVersions(wanted.version, own) > 0) {
    throw new ProvisioningError("provisioning.release_ahead_of_control_plane")
  }
  // Review L3: a shop stopped on purpose is not brought up by an upgrade
  const seen = await provisioner().probe(target)
  if (!seen.running) {
    throw new ProvisioningError("provisioning.shop_not_running")
  }
  if (!seen.healthy) {
    throw new ProvisioningError("provisioning.shop_unhealthy")
  }
  const control = controlOf()
  const to = control ? await control.configured() : null
  const built = to ? to.release : await provisioner().availableRelease(target)
  if (!built || !sameRelease(built, wanted)) {
    throw new ProvisioningError("provisioning.release_not_built")
  }
  const reported = reports.get(target.tenant_id) ?? null
  return {
    status: "succeeded",
    created: false,
    output: {
      from: reported ? reported.version : null,
      from_commit: reported ? reported.commit.slice(0, 12) : null,
      to: wanted.version,
      to_commit: wanted.commit.slice(0, 12),
      ...(to
        ? { backend_id: shortId(to.backend.id), storefront_id: shortId(to.storefront.id) }
        : {}),
    },
  }
})

/**
 * 3. The shop stopped for its migrations (local). Not undone (review M2):
 * locally every shop runs the one build, already the target, so a start
 * after a failed migration would run the new code on a half-migrated
 * database. A failure leaves the shop stopped with the failed step's code;
 * the backup taken just before is the way back (runbook), "Başlat" the
 * way forward.
 *
 * F16, an image provisioner: skipped. The old processes keep running
 * through the migrations (the new image's, `upgrade_migrate`): with
 * backward-compatible migrations (docs/10) the old code reads the
 * migrated database, and a failed migration leaves the shop as it was.
 */
export const upgradeStopStep = provisionStep(
  // Its own name: the run kinds' steps are told apart on the run's page
  "upgrade_stop",
  async (input, container) => {
    if (controlOf()) {
      return { status: "skipped", created: false, output: { kept_running: true } }
    }
    const { target } = await contextOf(container, input.tenant_id)
    if (!(await provisioner().probe(target)).running) {
      return { status: "skipped", created: false, output: { running: false } }
    }
    await provisioner().stop(target)
    return { status: "succeeded", created: false, output: { running: false } }
  }
)

/**
 * 5. Started on the new release. Local: not undone (a failed health
 * check leaves it up, said why).
 *
 * F16, an image provisioner: the shop's processes replaced by ones of the
 * configured images (backend, then storefront, each awaited healthy).
 * Already on them (a retry after it went): skipped. When they do not come
 * up, the images that ran are started again and the step fails with
 * `provisioning.upgrade_rolled_back` (`provisioning.upgrade_rollback_failed`
 * when that fails too: nothing of the shop runs). Undone when a later
 * step fails: back on the old images. Only safe because migrations are
 * backward compatible (adr/0091 §5, docs/10); the database is never restored.
 */
export const upgradeStartStep = provisionStep<{ target: ProvisionTarget; back: ShopImages }>(
  "upgrade_start",
  async (input, container) => {
    const { target } = await contextOf(container, input.tenant_id)
    const control = controlOf()
    if (!control) {
      if ((await provisioner().probe(target)).running) {
        return { status: "skipped", created: false, output: { running: true } }
      }
      await provisioner().start(target)
      return { status: "succeeded", created: false, output: { port: target.port } }
    }
    const to = imagesOnly(await control.configured())
    const running = await control.running(target)
    if (sameImages(to, running)) {
      return { status: "skipped", created: false, output: { already: true } }
    }
    // Down since the release step (a retry): back on what it was recorded on
    const back = running ?? target.images ?? null
    const { down_ms } = await switchOrRevert(container, input.run_id, target, to, back, {
      reverted: "provisioning.upgrade_rolled_back",
      failed: "provisioning.upgrade_rollback_failed",
    })
    return {
      status: "succeeded",
      created: back !== null,
      output: {
        down_ms,
        backend_id: shortId(to.backend.id),
        storefront_id: shortId(to.storefront.id),
      },
      ...(back ? { undo: { target, back } } : {}),
    }
  },
  async (undo, back, container) => {
    await switchBack(container, back.run_id, undo.target, undo.back)
  }
)
