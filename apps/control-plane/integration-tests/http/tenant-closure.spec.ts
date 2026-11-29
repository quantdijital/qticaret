import type { MedusaContainer } from "@medusajs/framework/types"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { usagePeriodOf } from "@qticaret/types/control-plane"
import { fakeState } from "../../src/lib/provisioning/fake-provisioner"
import { PROVISIONING_MODULE } from "../../src/modules/provisioning"
import type ProvisioningModuleService from "../../src/modules/provisioning/service"
import { ensureSigningKey, fleetOf, packageFor } from "../helpers/fleet"
import { reportAt, tenantsOf } from "../helpers/releases"
import { makeMember } from "../helpers/staff"
import type { HttpClient, Member } from "../helpers/staff"
import { auditRows, client, makeTenant, proved } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

interface Run {
  id: string
  kind: string
  status: string
  error_code: string | null
  steps?: { name: string; status: string; output: Record<string, unknown> | null }[]
}
interface Closure {
  closed_at: string | null
  retain_until: string | null
  purged_at: string | null
  removable: boolean
}

const RELEASE = { version: "0.0.0", commit: "abcdef1234567890" }

/**
 * F16.11: "Mağazayı kapat", "Kurulumu kaldır", "Kalıcı sil" and "Yeniden
 * aç" with the fake provisioner: the owner alone, a fresh proof, the slug
 * typed again; the final backup before the stop; the retention window by
 * the shop's orders; what a removal and a deletion take and keep; the
 * refusals.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    const container = (): MedusaContainer => getContainer()
    const runs = () => container().resolve<ProvisioningModuleService>(PROVISIONING_MODULE)
    let owner: Member
    let operator: Member

    beforeAll(async () => {
      owner = await makeMember(http, container(), "owner")
      operator = await makeMember(http, container(), "operator")
    })

    beforeEach(async () => {
      await ensureSigningKey(container())
      fakeState().failOn = null
    })

    const path = (id: string, action: string) => `/admin/cp/tenants/${id}${action}`

    async function finished(tenantId: string, runId: string): Promise<Run> {
      for (let i = 0; i < 200; i++) {
        const run = await runs().runOf(tenantId, runId)
        if (run.status !== "running") {
          const answer = await call.get(
            `/admin/cp/tenants/${tenantId}/provisioning/runs/${runId}`,
            owner
          )
          return (answer.data as { run: Run }).run
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      throw new Error("run did not finish")
    }

    async function act(tenantId: string, action: string, body: unknown, expected = 202) {
      const answer = await call.post(path(tenantId, action), body, owner, await proved(http, owner))
      expect({ status: answer.status, data: answer.data }).toMatchObject({ status: expected })
      return answer
    }

    async function run(tenantId: string, action: string, body: unknown): Promise<Run> {
      const answer = await act(tenantId, action, body)
      return await finished(tenantId, (answer.data as { run: Run }).run.id)
    }

    async function detail(tenantId: string) {
      return (await call.get(`/admin/cp/tenants/${tenantId}`, owner)).data as {
        tenant: { status: string }
        closure: Closure
        domains: unknown[]
        contacts: unknown[]
      }
    }

    async function liveShop() {
      const packageId = await packageFor(container(), `paket-${String(Date.now())}`)
      const tenant = await makeTenant(http, operator, { package_id: packageId })
      const setup = await call.post(
        `/admin/cp/tenants/${tenant.id}/provisioning`,
        {},
        operator,
        await proved(http, operator)
      )
      const done = await finished(tenant.id, (setup.data as { run: Run }).run.id)
      expect(done.status).toBe("succeeded")
      return tenant
    }

    async function pastWindow(tenantId: string) {
      await tenantsOf(container()).updateTenants({
        id: tenantId,
        retain_until: new Date(Date.now() - 1000),
      })
    }

    async function quietReport(tenantId: string) {
      const at = new Date()
      await fleetOf(container()).recordUsage(
        {
          version: 1,
          tenant_id: tenantId,
          reported_at: at.toISOString(),
          period: usagePeriodOf(at),
          counts: {
            products: 1,
            orders_this_month: 0,
            staff: 1,
            storage_mb: 1,
            llm_credits_this_month: 0,
          },
          last_order_at: null,
          release: RELEASE,
        },
        at
      )
    }

    it("is the owner's alone, behind a fresh proof and the slug typed again", async () => {
      const shop = await liveShop()
      const body = { confirm: shop.slug, reason: "Sözleşme bitti" }
      for (const action of ["/close", "/reopen", "/remove-setup", "/purge"]) {
        expect((await call.post(path(shop.id, action), body, operator)).status).toBe(403)
        expect((await call.post(path(shop.id, action), body, owner)).status).toBe(428)
      }
      const wrong = await act(shop.id, "/close", { ...body, confirm: "baska-magaza" }, 400)
      expect(wrong.data).toMatchObject({ message: "cp.confirm_mismatch" })
      // Nothing moved
      expect((await detail(shop.id)).tenant.status).toBe("active")
      expect(
        (
          await call.post(
            path(shop.id, "/close"),
            { confirm: shop.slug },
            owner,
            await proved(http, owner)
          )
        ).status
      ).toBe(400)
    })

    it("closes a shop that sold: final backup, stopped, closed, kept ten years", async () => {
      const shop = await liveShop()
      await reportAt(container(), shop.id, new Date(), RELEASE)
      const calls = fakeState().calls.length
      const closed = await run(shop.id, "/close", {
        confirm: ` ${shop.slug} `,
        reason: "Sözleşme bitti",
      })
      expect(closed).toMatchObject({ kind: "close", status: "succeeded" })
      expect(closed.steps?.map((step) => step.name)).toEqual([
        "backup",
        "order_count",
        "close_stop",
        "close_finish",
      ])
      const order = fakeState()
        .calls.slice(calls)
        .filter((name) => ["backup", "stop"].includes(name))
      expect(order).toEqual(["backup", "stop"])
      expect(fakeState().shops.get(shop.id)).toMatchObject({ running: false, database: true })

      const seen = await detail(shop.id)
      expect(seen.tenant.status).toBe("closed")
      const closedAt = new Date(seen.closure.closed_at ?? 0)
      const until = new Date(seen.closure.retain_until ?? 0)
      expect(until.getUTCFullYear() - closedAt.getUTCFullYear()).toBe(10)
      expect(seen.closure.purged_at).toBeNull()

      // Its window holds: no deletion; no other run starts it
      const early = await act(shop.id, "/purge", { confirm: shop.slug }, 409)
      expect(early.data).toMatchObject({ message: "cp.retention_window" })
      expect(
        (await act(shop.id, "/close", { confirm: shop.slug, reason: "Yeniden" }, 409)).data
      ).toMatchObject({ message: "cp.status_transition" })
      const start = await call.post(
        `/admin/cp/tenants/${shop.id}/provisioning/start`,
        {},
        owner,
        await proved(http, owner)
      )
      expect(start.status).toBe(409)

      const rows = await auditRows(container(), { resource_id: shop.id })
      expect(rows.some((row) => JSON.stringify(row).includes("closing"))).toBe(true)
    })

    it("stays closing when the final backup fails, and finishes when run again", async () => {
      const shop = await liveShop()
      fakeState().failOn = "backup"
      const failed = await run(shop.id, "/close", { confirm: shop.slug, reason: "Sözleşme bitti" })
      expect(failed).toMatchObject({ status: "failed", error_code: "provisioning.fake_failure" })
      expect((await detail(shop.id)).tenant.status).toBe("closing")
      expect(fakeState().shops.get(shop.id)?.running).toBe(true)
      const again = await run(shop.id, "/close", { confirm: shop.slug, reason: "Sözleşme bitti" })
      expect(again.status).toBe("succeeded")
      expect((await detail(shop.id)).tenant.status).toBe("closed")
    })

    it("keeps a live shop that never sold too (fail-safe); deletion past its window keeps the record", async () => {
      const shop = await liveShop()
      await quietReport(shop.id)
      const closing = await run(shop.id, "/close", {
        confirm: shop.slug,
        reason: "Hiç satış olmadı",
      })
      expect(closing.steps?.find((step) => step.name === "order_count")?.output).toEqual({
        orders: 0,
      })
      const closed = await detail(shop.id)
      // It went live: its own count of 0 does not shorten the window (review M1)
      expect(
        new Date(closed.closure.retain_until ?? 0).getUTCFullYear() -
          new Date(closed.closure.closed_at ?? 0).getUTCFullYear()
      ).toBe(10)
      await pastWindow(shop.id)

      const purged = await run(shop.id, "/purge", { confirm: shop.slug })
      expect(purged).toMatchObject({ kind: "purge", status: "succeeded" })
      expect(fakeState().shops.get(shop.id)).toMatchObject({
        database: false,
        secrets: null,
        backups: [],
      })
      const seen = await detail(shop.id)
      expect(seen.tenant.status).toBe("closed")
      expect(seen.closure.purged_at).not.toBeNull()
      expect(seen.domains).toEqual([])
      expect(seen.contacts).toEqual([])
      expect((await act(shop.id, "/purge", { confirm: shop.slug }, 409)).data).toMatchObject({
        message: "cp.tenant_purged",
      })
      expect((await act(shop.id, "/reopen", { reason: "Geri döndü" }, 409)).data).toMatchObject({
        message: "cp.reopen_needs_restore",
      })
    })

    it("keeps the data when the shop's own count cannot be read, and still closes", async () => {
      const shop = await liveShop()
      fakeState().failOn = "runTenantCommand:order-count"
      const closing = await run(shop.id, "/close", { confirm: shop.slug, reason: "Sözleşme bitti" })
      expect(closing.status).toBe("succeeded")
      const counted = closing.steps?.find((step) => step.name === "order_count")
      expect(counted?.output).toEqual({ orders: null })
      const seen = await detail(shop.id)
      expect(seen.tenant.status).toBe("closed")
      expect(new Date(seen.closure.retain_until ?? 0).getTime()).toBeGreaterThan(
        Date.now() + 9 * 365 * 24 * 3600 * 1000
      )
    })

    it("marks a deletion before it deletes: no reopening after a half one, which runs again", async () => {
      const shop = await liveShop()
      await quietReport(shop.id)
      await run(shop.id, "/close", { confirm: shop.slug, reason: "Hiç satış olmadı" })
      await pastWindow(shop.id)
      fakeState().failOn = "dropDatabase"
      const failed = await run(shop.id, "/purge", { confirm: shop.slug })
      expect(failed.status).toBe("failed")
      expect((await detail(shop.id)).closure.purged_at).not.toBeNull()
      expect((await act(shop.id, "/reopen", { reason: "Geri döndü" }, 409)).data).toMatchObject({
        message: "cp.reopen_needs_restore",
      })
      expect((await run(shop.id, "/purge", { confirm: shop.slug })).status).toBe("succeeded")
      expect(fakeState().shops.get(shop.id)).toMatchObject({ database: false, secrets: null })
    })

    it("deletes a sold shop only past its window", async () => {
      const shop = await liveShop()
      await reportAt(container(), shop.id, new Date(), RELEASE)
      await run(shop.id, "/close", { confirm: shop.slug, reason: "Sözleşme bitti" })
      await tenantsOf(container()).updateTenants({
        id: shop.id,
        retain_until: new Date(Date.now() - 1000),
      })
      expect((await run(shop.id, "/purge", { confirm: shop.slug })).status).toBe("succeeded")
    })

    it("reopens a closed shop whose data is here: by its payments, started, its dates cleared", async () => {
      const shop = await liveShop()
      await run(shop.id, "/close", { confirm: shop.slug, reason: "Ara verildi" })
      const closedKeys = await fleetOf(container()).tenantKeys(shop.id)
      expect(closedKeys.length).toBeGreaterThan(0)
      expect(closedKeys.every((key) => key.status === "retired")).toBe(true)
      expect((await act(shop.id, "/reopen", { reason: "ab" }, 400)).status).toBe(400)
      const started = await run(shop.id, "/reopen", { reason: "Geri döndü" })
      expect(started).toMatchObject({ kind: "start", status: "succeeded" })
      const seen = await detail(shop.id)
      expect(seen.tenant.status).toBe("active")
      expect(seen.closure).toMatchObject({ closed_at: null, retain_until: null, purged_at: null })
      expect(fakeState().shops.get(shop.id)?.running).toBe(true)
      // Review I1: retired while closed, the newest back on reopening
      const keys = await fleetOf(container()).tenantKeys(shop.id)
      expect(keys.filter((key) => key.status === "active")).toHaveLength(1)
    })

    it("removes a setup that never went live, refuses one that did", async () => {
      // Never started: nothing was made, only the record closes
      const bare = await makeTenant(http, operator, {})
      expect((await detail(bare.id)).closure.removable).toBe(true)
      const removed = await run(bare.id, "/remove-setup", { confirm: bare.slug })
      expect(removed).toMatchObject({ kind: "remove", status: "succeeded" })
      expect((await detail(bare.id)).tenant.status).toBe("closed")

      // A failed setup (its package set, so it got a port): its port, database and store taken down
      const failed = await makeTenant(http, operator, {
        package_id: await packageFor(container(), `paket-${String(Date.now())}`),
      })
      fakeState().failOn = "start"
      const setup = await call.post(
        `/admin/cp/tenants/${failed.id}/provisioning`,
        {},
        operator,
        await proved(http, operator)
      )
      expect((await finished(failed.id, (setup.data as { run: Run }).run.id)).status).toBe("failed")
      const calls = fakeState().calls.length
      expect((await run(failed.id, "/remove-setup", { confirm: failed.slug })).status).toBe(
        "succeeded"
      )
      expect(fakeState().calls.slice(calls)).toEqual(
        expect.arrayContaining(["dropDatabase", "removeRuntimeSecrets", "removeBackups"])
      )
      const seen = await detail(failed.id)
      expect(seen.tenant.status).toBe("closed")
      expect(seen.closure.purged_at).not.toBeNull()

      // A setup that left its database: the shop's own count decides (review M2)
      const left = await makeTenant(http, operator, {
        package_id: await packageFor(container(), `paket-${String(Date.now())}`),
      })
      fakeState().failOn = "start"
      const leftSetup = await call.post(
        `/admin/cp/tenants/${left.id}/provisioning`,
        {},
        operator,
        await proved(http, operator)
      )
      await finished(left.id, (leftSetup.data as { run: Run }).run.id)
      const fake = fakeState().shops.get(left.id)
      if (!fake) {
        throw new Error("no fake shop")
      }
      Object.assign(fake, { database: true, secrets: { DATABASE_URL: "x" }, orders: 2 })
      const sold = await run(left.id, "/remove-setup", { confirm: left.slug })
      expect(sold).toMatchObject({ status: "failed", error_code: "cp.tenant_has_orders" })
      fake.orders = 0
      fakeState().failOn = "runTenantCommand:order-count"
      const unknown = await run(left.id, "/remove-setup", { confirm: left.slug })
      expect(unknown).toMatchObject({ status: "failed", error_code: "cp.order_count_unknown" })
      expect(fake.database).toBe(true)
      expect((await detail(left.id)).tenant.status).toBe("provisioning")
      expect((await run(left.id, "/remove-setup", { confirm: left.slug })).status).toBe("succeeded")
      expect(fake.database).toBe(false)

      const live = await liveShop()
      expect((await detail(live.id)).closure.removable).toBe(false)
      expect((await act(live.id, "/remove-setup", { confirm: live.slug }, 409)).data).toMatchObject(
        { message: "cp.tenant_not_provisioning" }
      )
    })
  },
})
