import type { MedusaContainer } from "@medusajs/framework/types"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { fakeState } from "../../src/lib/provisioning/fake-provisioner"
import type { ShopImages } from "../../src/lib/provisioning/provisioner"
import { startRun } from "../../src/lib/provisioning/runs"
import { upgradeShop } from "../../src/lib/provisioning/upgrade-shop"
import { PROVISIONING_MODULE } from "../../src/modules/provisioning"
import type ProvisioningModuleService from "../../src/modules/provisioning/service"
import { ensureSigningKey, packageFor } from "../helpers/fleet"
import { makeMember } from "../helpers/staff"
import type { HttpClient, Member } from "../helpers/staff"
import { auditRows, client, makeTenant, proved } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

interface Step {
  name: string
  status: string
  error_code: string | null
  output: Record<string, unknown> | null
}
interface Run {
  id: string
  kind: string
  status: string
  error_code: string | null
  steps?: Step[]
}
interface Release {
  backend: { ref: string; id: string }
  storefront: { ref: string; id: string }
  version: string | null
}
interface State {
  images: { current: Release; previous: Release | null } | null
}

const COMMIT = "abcdef1234567890"
// Stand-in image ids: one letter repeated, no real image's
const id = (c: string) => `sha256:${c.repeat(64)}`
const OLD: ShopImages = {
  backend: { ref: "registry.internal/qt/backend:1.0.0", id: id("a") },
  storefront: { ref: "registry.internal/qt/storefront:1.0.0", id: id("b") },
}
const NEW: ShopImages = {
  backend: { ref: "registry.internal/qt/backend:1.1.0", id: id("c") },
  storefront: { ref: "registry.internal/qt/storefront:1.1.0", id: id("d") },
}
const statusOf = (run: Run) =>
  Object.fromEntries((run.steps ?? []).map((step) => [step.name, step.status]))
const stepOf = (run: Run, name: string) => run.steps?.find((step) => step.name === name)

/**
 * F16 (adr/0091 §5): a shop of images upgraded and rolled back, with the
 * fake as a provisioner of images. The migration runs with the new image
 * while the old keeps running; new images that do not come up give way to
 * the old ones; the record keeps what runs and what ran before; "Önceki
 * imaja dön" switches images only. One run of a shop at a time.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    const container = (): MedusaContainer => getContainer()
    const runs = () => container().resolve<ProvisioningModuleService>(PROVISIONING_MODULE)
    let owner: Member
    let operator: Member
    let readonly: Member

    beforeAll(async () => {
      owner = await makeMember(http, container(), "owner")
      operator = await makeMember(http, container(), "operator")
      readonly = await makeMember(http, container(), "readonly")
    })

    beforeEach(async () => {
      await ensureSigningKey(container())
      fakeState().failOn = null
      fakeState().built = { version: "0.0.0", commit: COMMIT }
      fakeState().images = {
        configured: OLD,
        present: [OLD.backend.id, OLD.storefront.id, NEW.backend.id, NEW.storefront.id],
        broken: [],
      }
    })

    afterAll(() => {
      fakeState().images = null
    })

    const base = (tenantId: string) => `/admin/cp/tenants/${tenantId}/provisioning`

    async function finished(tenantId: string, runId: string): Promise<Run> {
      for (let i = 0; i < 200; i++) {
        const run = await runs().runOf(tenantId, runId)
        if (run.status !== "running") {
          const answer = await call.get(`${base(tenantId)}/runs/${runId}`, operator)
          return (answer.data as { run: Run }).run
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      throw new Error("run did not finish")
    }

    async function start(tenantId: string, action: string, member: Member = operator) {
      const answer = await call.post(
        `${base(tenantId)}${action}`,
        {},
        member,
        await proved(http, member)
      )
      expect(answer.status).toBe(202)
      return await finished(tenantId, (answer.data as { run: Run }).run.id)
    }

    const state = async (tenantId: string) =>
      (await call.get(base(tenantId), operator)).data as unknown as State

    /** A shop set up on OLD with its target set; the control plane's images then NEW. */
    async function liveShop() {
      const packageId = await packageFor(container(), `paket-${String(Date.now())}`)
      const tenant = await makeTenant(http, operator, { package_id: packageId })
      const setup = await start(tenant.id, "")
      expect(setup.status).toBe("succeeded")
      expect(stepOf(setup, "record_images")?.output).toMatchObject({ change: "first" })
      const added = await call.post(
        "/admin/cp/releases",
        { version: "0.0.0", commit: COMMIT },
        owner,
        await proved(http, owner)
      )
      const releaseId =
        added.status === 200
          ? (added.data as { release: { id: string } }).release.id
          : (
              (await call.get("/admin/cp/releases", owner)).data as {
                releases: { id: string; version: string }[]
              }
            ).releases.find((each) => each.version === "0.0.0")?.id
      const set = await call.post(
        `/admin/cp/tenants/${tenant.id}/target-release`,
        { release_id: releaseId, reason: "Yeni sürüme geçiş" },
        owner,
        await proved(http, owner)
      )
      expect(set.status).toBe(200)
      const images = fakeState().images
      if (images) {
        images.configured = NEW
      }
      return tenant
    }

    const shopOf = (tenantId: string) => fakeState().shops.get(tenantId)

    it("migrates with the new image while the old runs, then switches and records both", async () => {
      const shop = await liveShop()
      expect((await state(shop.id)).images).toMatchObject({
        current: { backend: OLD.backend, storefront: OLD.storefront },
        previous: null,
      })
      const before = fakeState().calls.length
      const run = await start(shop.id, "/upgrade", owner)
      expect(run).toMatchObject({ kind: "upgrade", status: "succeeded", error_code: null })
      expect(statusOf(run)).toEqual({
        release: "succeeded",
        backup: "succeeded",
        upgrade_stop: "skipped",
        upgrade_migrate: "succeeded",
        upgrade_start: "succeeded",
        health: "succeeded",
        record_images: "succeeded",
      })
      // Nothing stopped before the migrations went: the switch is the only stop
      const calls = fakeState()
        .calls.slice(before)
        .filter((name) => ["backup", "stop", "runTenantCommand:migrate", "switchTo"].includes(name))
      expect(calls).toEqual(["backup", "runTenantCommand:migrate", "switchTo"])
      expect(shopOf(shop.id)?.migrated.at(-1)).toBe(NEW.backend.id)
      expect(shopOf(shop.id)?.images).toEqual(NEW)
      expect(stepOf(run, "upgrade_start")?.output).toMatchObject({ down_ms: 5 })
      expect(stepOf(run, "record_images")?.output).toMatchObject({ change: "upgraded" })
      expect((await state(shop.id)).images).toMatchObject({
        current: { backend: NEW.backend, storefront: NEW.storefront, version: "0.0.0" },
        previous: { backend: OLD.backend, storefront: OLD.storefront },
      })

      // A retry after it went switches nothing
      const again = await start(shop.id, "/upgrade")
      expect(again.status).toBe("succeeded")
      expect(statusOf(again)).toMatchObject({ upgrade_start: "skipped" })
      expect(stepOf(again, "record_images")?.output).toMatchObject({ change: "same" })
      expect((await state(shop.id)).images?.previous).toMatchObject({ backend: OLD.backend })

      // A start afterwards runs the recorded images, whatever the control plane's are now
      const images = fakeState().images
      if (images) {
        images.configured = OLD
      }
      expect((await start(shop.id, "/stop")).status).toBe("succeeded")
      expect((await start(shop.id, "/start")).status).toBe("succeeded")
      expect(shopOf(shop.id)?.images).toEqual(NEW)
    })

    it("puts the old images back when the new ones do not come up", async () => {
      const shop = await liveShop()
      fakeState().images?.broken.push(NEW.backend.id)
      const run = await start(shop.id, "/upgrade")
      expect(run).toMatchObject({
        status: "failed",
        error_code: "provisioning.upgrade_rolled_back",
      })
      expect(statusOf(run)).toMatchObject({
        backup: "succeeded",
        upgrade_migrate: "succeeded",
        upgrade_start: "failed",
        health: "pending",
        record_images: "pending",
      })
      expect(shopOf(shop.id)).toMatchObject({ running: true, images: OLD })
      expect(shopOf(shop.id)?.backups).toHaveLength(1)
      // The record never moved; the database was never restored (images only)
      expect((await state(shop.id)).images).toMatchObject({
        current: { backend: OLD.backend },
        previous: null,
      })

      // The fleet's call says the same, and that the shop still serves
      const outcome = await upgradeShop(container(), shop.id)
      expect(outcome).toMatchObject({
        status: "failed",
        error_code: "provisioning.upgrade_rolled_back",
        rolled_back: true,
        down_ms: null,
      })
    })

    it("leaves the old images running when the migration fails", async () => {
      const shop = await liveShop()
      const before = fakeState().calls.length
      fakeState().failOn = "runTenantCommand:migrate"
      const run = await start(shop.id, "/upgrade")
      expect(run).toMatchObject({ status: "failed", error_code: "provisioning.fake_failure" })
      expect(statusOf(run)).toMatchObject({
        upgrade_stop: "skipped",
        upgrade_migrate: "failed",
        upgrade_start: "pending",
      })
      const touched = fakeState()
        .calls.slice(before)
        .filter((name) => ["stop", "start", "switchTo"].includes(name))
      expect(touched).toEqual([])
      expect(shopOf(shop.id)).toMatchObject({ running: true, healthy: true, images: OLD })
    })

    it("undoes the switch when a later step fails", async () => {
      const shop = await liveShop()
      const { done } = await startRun(container(), {
        tenant_id: shop.id,
        kind: "upgrade",
        requested_by: null,
        fail_at: "record_images",
      })
      const failed = await done
      expect(failed.error_code).toBe("provisioning.injected_failure")
      expect(Object.fromEntries((failed.steps ?? []).map((s) => [s.name, s.status]))).toMatchObject(
        { upgrade_start: "compensated", record_images: "failed" }
      )
      expect(shopOf(shop.id)).toMatchObject({ running: true, images: OLD })
    })

    it("puts the shop back on its previous images, images only, behind a fresh proof", async () => {
      const shop = await liveShop()
      expect((await start(shop.id, "/upgrade")).status).toBe("succeeded")
      const path = `${base(shop.id)}/rollback`
      expect((await call.post(path, {}, readonly)).status).toBe(403)
      expect((await call.post(path, {}, operator)).status).toBe(428)
      expect((await call.post(path, { x: 1 }, owner, await proved(http, owner))).status).toBe(400)

      const backups = shopOf(shop.id)?.backups.length
      const migrated = shopOf(shop.id)?.migrated.length
      const run = await start(shop.id, "/rollback", operator)
      expect(run).toMatchObject({ kind: "rollback", status: "succeeded", error_code: null })
      expect(statusOf(run)).toEqual({
        rollback_check: "succeeded",
        rollback_switch: "succeeded",
        health: "succeeded",
        record_images: "succeeded",
      })
      expect(stepOf(run, "record_images")?.output).toMatchObject({ change: "rolled_back" })
      expect(shopOf(shop.id)?.images).toEqual(OLD)
      // No backup, no migration, nothing restored
      expect(shopOf(shop.id)?.backups.length).toBe(backups)
      expect(shopOf(shop.id)?.migrated.length).toBe(migrated)
      expect((await state(shop.id)).images).toMatchObject({
        current: { backend: OLD.backend },
        previous: null,
      })
      const rows = await auditRows(container(), { resource_id: shop.id })
      expect(rows.some((row) => JSON.stringify(row).includes("/provisioning/rollback"))).toBe(true)

      // One step back only
      const twice = await start(shop.id, "/rollback")
      expect(twice).toMatchObject({
        status: "failed",
        error_code: "provisioning.no_previous_images",
      })
      expect(statusOf(twice)).toMatchObject({
        rollback_check: "failed",
        rollback_switch: "pending",
      })
    })

    it("refuses a rollback with no previous images, or whose images are gone, touching nothing", async () => {
      const shop = await liveShop()
      const before = fakeState().calls.length
      const none = await start(shop.id, "/rollback")
      expect(none).toMatchObject({
        status: "failed",
        error_code: "provisioning.no_previous_images",
      })

      expect((await start(shop.id, "/upgrade")).status).toBe("succeeded")
      const images = fakeState().images
      if (images) {
        images.present = [NEW.backend.id, NEW.storefront.id]
      }
      const gone = await start(shop.id, "/rollback")
      expect(gone).toMatchObject({ status: "failed", error_code: "provisioning.image_missing" })
      expect(shopOf(shop.id)).toMatchObject({ running: true, images: NEW })
      expect(
        fakeState()
          .calls.slice(before)
          .filter((name) => name === "switchTo")
      ).toHaveLength(1)
    })

    it("never brings up by a rollback a shop stopped on purpose", async () => {
      const shop = await liveShop()
      expect((await start(shop.id, "/upgrade")).status).toBe("succeeded")
      expect((await start(shop.id, "/stop")).status).toBe("succeeded")
      const run = await start(shop.id, "/rollback")
      expect(run).toMatchObject({ status: "failed", error_code: "provisioning.shop_not_running" })
      expect(shopOf(shop.id)).toMatchObject({ running: false })
    })

    it("runs one operation of a shop at a time", async () => {
      const shop = await liveShop()
      const held = await runs().openRun({
        tenant_id: shop.id,
        kind: "backup",
        provider: "fake",
        requested_by: null,
        steps: ["backup"],
      })
      for (const action of ["/upgrade", "/rollback"]) {
        const answer = await call.post(
          `${base(shop.id)}${action}`,
          {},
          owner,
          await proved(http, owner)
        )
        expect(answer.status).toBe(409)
        expect(answer.data).toMatchObject({ message: "cp.provisioning_busy" })
      }
      await runs().finishRun(held.id, "succeeded", null)
      expect(shopOf(shop.id)?.images).toEqual(OLD)
    })

    it("refuses an upgrade before the backup when the new images are not on the host", async () => {
      const shop = await liveShop()
      const images = fakeState().images
      if (images) {
        images.present = [OLD.backend.id, OLD.storefront.id]
      }
      const run = await start(shop.id, "/upgrade")
      expect(run).toMatchObject({ status: "failed", error_code: "provisioning.image_missing" })
      expect(statusOf(run)).toMatchObject({ release: "failed", backup: "pending" })
      expect(shopOf(shop.id)).toMatchObject({ running: true, images: OLD, backups: [] })
    })
  },
})
