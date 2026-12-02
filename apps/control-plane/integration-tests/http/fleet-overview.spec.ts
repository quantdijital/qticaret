import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { provisioningIn } from "../../src/workflows/modules"
import { billingOf, day } from "../helpers/billing"
import { fleetOf } from "../helpers/fleet"
import { failProbes, moveThrough, reportAt } from "../helpers/releases"
import { makeMember } from "../helpers/staff"
import type { HttpClient, Member } from "../helpers/staff"
import { client, makeTenant } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

const COMMIT = "4f9c2a1d7e3b5a6c7d8e9f0a1b2c3d4e5f607182"
const HOUR = 60 * 60 * 1000

interface OperationRow {
  run_id: string
  kind: string
  tenant: { id: string; name: string | null }
  requested_by: string | null
  silent: boolean
  step: { name: string; error_code: string | null } | null
  steps: { total: number; done: number }
}

/**
 * Stage one of the control plane's redesign: the fleet's picture
 * (`GET /admin/cp/fleet-overview`, every role), its runs
 * (`GET /admin/cp/operations`, who reads a shop's runs), the shops list's
 * views and order, and the support summary's oldest wait.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    let operator: Member
    let readonly: Member
    let finance: Member

    beforeAll(async () => {
      operator = await makeMember(http, getContainer(), "operator")
      readonly = await makeMember(http, getContainer(), "readonly")
      finance = await makeMember(http, getContainer(), "finance")
    })

    it("pictures the fleet, its runs and the list's views from what the modules keep", async () => {
      const container = getContainer()
      const [a, b, c] = [
        await makeTenant(http, operator, { name: "Ada Seramik" }),
        await makeTenant(http, operator, { name: "Bursa Havlu" }),
        await makeTenant(http, operator, { name: "Çınar Kitabevi" }),
      ]
      await moveThrough(container, a.id, ["active"])
      await moveThrough(container, b.id, ["active"])
      // A: its backend unhealthy (three failed probes), its payment ten days late
      await failProbes(container, a.id, "backend", 3)
      const [sub] = await billingOf(container).createSubscriptions([
        {
          tenant_id: a.id,
          package_id: "pkg_none",
          price: 49_000,
          period: "monthly",
          started_on: day(-60),
          trial_ends_on: null,
          current_period_start: day(-10),
          current_period_end: day(20),
          anchor_day: 1,
          grace_days: 7,
          status: "past_due",
        },
      ])
      await billingOf(container).createCharges([
        {
          subscription_id: sub?.id ?? "",
          tenant_id: a.id,
          period: "monthly",
          period_start: day(-10),
          period_end: day(20),
          amount: 49_000,
          list_amount: 49_000,
          due_on: day(-10),
          status: "open",
        },
      ])
      // Both report; B runs an older release than the target both have
      const fleet = fleetOf(container)
      const release = await fleet.addRelease({
        version: "1.6.0",
        commit: COMMIT,
        notes: null,
        created_by: operator.userId,
      })
      await reportAt(container, a.id, new Date(Date.now() - HOUR), {
        version: "1.6.0",
        commit: COMMIT.slice(0, 12),
      })
      await reportAt(container, b.id, new Date(Date.now() - HOUR), {
        version: "1.5.2",
        commit: "b81e07c94a12",
      })
      for (const id of [a.id, b.id]) {
        await fleet.setTarget({
          tenant_id: id,
          release_id: release.id,
          actor: operator.userId,
          reason: "Kasım sürümü",
        })
      }
      // C: its setup under way, on its migrations; B: a backup that failed
      const runs = provisioningIn(container)
      const setup = await runs.openRun({
        tenant_id: c.id,
        kind: "create",
        provider: "fake",
        requested_by: operator.userId,
        steps: ["allocate", "database", "migrate", "start"],
      })
      for (const step of ["allocate", "database"]) {
        await runs.stepStarted(setup.id, step)
        await runs.stepEnded(setup.id, step, { status: "succeeded", created: true })
      }
      await runs.stepStarted(setup.id, "migrate")
      const backup = await runs.openRun({
        tenant_id: b.id,
        kind: "backup",
        provider: "fake",
        requested_by: null,
        steps: ["backup"],
      })
      await runs.stepStarted(backup.id, "backup")
      await runs.stepEnded(backup.id, "backup", {
        status: "failed",
        error_code: "provisioning.backup_disk_full",
      })
      await runs.finishRun(backup.id, "failed", "provisioning.backup_disk_full")

      // The overview: every role, counts only
      const overview = await call.get("/admin/cp/fleet-overview", readonly)
      expect(overview.status).toBe(200)
      expect(overview.headers["cache-control"]).toBe("no-store")
      expect(overview.data).toMatchObject({
        live: 3,
        health: { healthy: 0, failing: 0, unhealthy: 1, unknown: 2 },
        versions: {
          rows: [
            { version: "1.6.0", shops: 1, target: true },
            { version: "1.5.2", shops: 1, target: false },
          ],
          on_target: 1,
          off_target: 1,
          no_report: 1,
        },
        backups: { succeeded: 0, failed: 1, never: 1, oldest: null },
        views: { unhealthy: 1, off_target: 1, setup_incomplete: 0, overdue: 1, operating: 1 },
      })

      // The operations: who reads a shop's runs only
      expect((await call.get("/admin/cp/operations", readonly)).status).toBe(403)
      expect((await call.get("/admin/cp/operations", finance)).status).toBe(403)
      const ops = await call.get("/admin/cp/operations", operator)
      expect(ops.status).toBe(200)
      const answer = ops.data as {
        running: OperationRow[]
        failed: OperationRow[]
        counts: { running: number; failed_7d: number }
        days: { day: string; succeeded: number; failed: number }[]
      }
      expect(answer.counts).toEqual({ running: 1, failed_7d: 1 })
      expect(answer.running).toHaveLength(1)
      expect(answer.running[0]).toMatchObject({
        run_id: setup.id,
        kind: "create",
        tenant: { id: c.id, name: "Çınar Kitabevi" },
        step: { name: "migrate", error_code: null },
        steps: { total: 4, done: 2 },
        silent: false,
      })
      expect(typeof answer.running[0]?.requested_by).toBe("string")
      expect(answer.failed).toHaveLength(1)
      expect(answer.failed[0]).toMatchObject({
        run_id: backup.id,
        tenant: { id: b.id },
        requested_by: null,
        step: { name: "backup", error_code: "provisioning.backup_disk_full" },
      })
      expect(answer.days).toHaveLength(14)
      expect(answer.days.at(-1)).toEqual({ day: day(0), succeeded: 0, failed: 1 })

      // The list's views and order; each row its overdue flag and its run under way
      const listOf = async (query: string, as: Member = readonly) =>
        (await call.get(`/admin/cp/tenants?${query}`, as)).data as {
          tenants: {
            id: string
            overdue: boolean
            operation: { run_id: string | null; kind: string; step: string | null } | null
          }[]
          count: number
        }
      expect((await listOf("view=unhealthy")).tenants.map((row) => row.id)).toEqual([a.id])
      expect((await listOf("view=off_target")).tenants.map((row) => row.id)).toEqual([b.id])
      const overdue = await listOf("view=overdue")
      expect(overdue.tenants.map((row) => [row.id, row.overdue])).toEqual([[a.id, true]])
      const operating = await listOf("view=operating", operator)
      expect(operating.tenants.map((row) => row.id)).toEqual([c.id])
      expect(operating.tenants[0]?.overdue).toBe(false)
      expect(operating.tenants[0]?.operation).toMatchObject({ kind: "create", step: "migrate" })
      // A role that may not read runs learns that one runs, not which or at which step
      const seen = (await listOf("view=operating")).tenants[0]?.operation
      expect(seen).toMatchObject({ run_id: null, kind: "create", step: null })
      expect((await listOf("sort=name")).tenants.map((row) => row.id)).toEqual([a.id, b.id, c.id])
      expect((await listOf("sort=-name")).tenants.map((row) => row.id)).toEqual([c.id, b.id, a.id])
      expect((await call.get("/admin/cp/tenants?view=nope", readonly)).status).toBe(400)

      // The support summary also says how many are open and since when the oldest waits
      const summary = await call.get("/admin/cp/support-requests/summary", readonly)
      expect(summary.data).toEqual({ unread: 0, waiting: 0, open: 0, oldest_waiting_at: null })
    })
  },
})
