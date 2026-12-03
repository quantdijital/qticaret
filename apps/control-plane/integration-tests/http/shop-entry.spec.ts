import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { SHOP_NO_PATTERN } from "@qticaret/types/control-plane"
import { provisioningIn, tenantsIn } from "../../src/workflows/modules"
import { anyStatus, makeMember } from "../helpers/staff"
import type { HttpClient, Member } from "../helpers/staff"
import { client, makeTenant } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

interface Knex {
  raw: (sql: string, bindings: unknown[]) => Promise<unknown>
}

// This file counts the entry's real per-address limit (20 in 15 minutes), not the relaxed one
process.env["RATE_LIMIT_RELAXED"] = ""

/**
 * Every shop has a Mağaza No (owner decision 2026-11-29), shown to staff
 * and searchable. The local redirect page's
 * `GET /public/shop-entry/:code` (adr/0091 addendum 2026-12-02) answers
 * only an open local shop's panel address for its shop code, one and the
 * same 404 for anything else (its Mağaza No too), no faster, never once
 * deployed, and is counted per address.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    let operator: Member

    beforeAll(async () => {
      operator = await makeMember(http, getContainer(), "operator")
    })

    const entry = async (code: string) => {
      const startedAt = Date.now()
      const answer = await http.get(`/public/shop-entry/${code}`, anyStatus)
      return { ...answer, ms: Date.now() - startedAt }
    }

    /** A shop the fake provisioner "runs" on `port`: its code and Mağaza No. */
    const runningShop = async (port: number) => {
      const made = await makeTenant(http, operator)
      const now = new Date()
      await provisioningIn(getContainer()).createProvisioningRuns([
        {
          tenant_id: made.id,
          kind: "create",
          status: "succeeded",
          provider: "fake",
          port,
          started_at: now,
          finished_at: now,
          heartbeat_at: now,
        },
      ])
      const { shop_no } = await tenantsIn(getContainer()).tenantOf(made.id)
      return { id: made.id, slug: made.slug, shop_no }
    }

    it("gives every new shop its own number, shown and searchable", async () => {
      const first = await makeTenant(http, operator)
      const second = await makeTenant(http, operator)
      const a = await tenantsIn(getContainer()).tenantOf(first.id)
      const b = await tenantsIn(getContainer()).tenantOf(second.id)
      expect(a.shop_no).toMatch(SHOP_NO_PATTERN)
      expect(b.shop_no).toMatch(SHOP_NO_PATTERN)
      expect(a.shop_no).not.toBe(b.shop_no)

      const detail = await call.get(`/admin/cp/tenants/${first.id}`, operator)
      const shown = (detail.data as { tenant: { shop_no: string; panel_hostname: string } }).tenant
      expect(shown.shop_no).toBe(a.shop_no)
      // Beside it, where the owner signs in: the code under the platform's domain, never the number
      expect(shown.panel_hostname).toMatch(new RegExp(`^${first.slug}\\.[a-z0-9.-]+$`))

      const list = await call.get(`/admin/cp/tenants?q=${a.shop_no}`, operator)
      const rows = (list.data as { tenants: { id: string; shop_no: string }[] }).tenants
      expect(rows.map((row) => row.id)).toEqual([first.id])
      expect(rows[0]?.shop_no).toBe(a.shop_no)
    })

    it("never gives a soft-deleted shop's number again, in the database itself", async () => {
      const made = await makeTenant(http, operator)
      const tenants = tenantsIn(getContainer())
      const { shop_no } = await tenants.tenantOf(made.id)
      await tenants.softDeleteTenants([made.id])
      const pg = getContainer().resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
      // The index over every row (IDX_tenant_shop_no_ever), not only the live ones
      await expect(
        pg.raw(
          `INSERT INTO tenant (id, slug, shop_no, name, status, status_changed_at, created_at, updated_at)
           VALUES ('ten_shopnoclash', 'shopno-clash', ?, 'x', 'provisioning', now(), now(), now())`,
          [shop_no]
        )
      ).rejects.toThrow(/IDX_tenant_shop_no_ever/)
    })

    it("opens an open local shop's panel and answers everything else the same", async () => {
      const tenants = tenantsIn(getContainer())
      const shop = await runningShop(9251)

      // Being set up: as unknown
      const setting = await entry(shop.slug)
      expect(setting.status).toBe(404)

      await tenants.updateTenants({ id: shop.id, status: "active" })
      const open = await entry(shop.slug)
      expect(open.status).toBe(200)
      expect(open.data).toEqual({ url: "http://localhost:10251/" })
      expect(open.headers["cache-control"]).toBe("no-store")
      // The code only: its Mağaza No opens nothing (adr/0091 addendum §6)
      const byNumber = await entry(shop.shop_no)

      await tenants.updateTenants({ id: shop.id, status: "closed" })
      const closed = await entry(shop.slug)
      const unknown = await entry(`${shop.slug}x`)
      const malformed = await entry("0123")
      for (const answer of [setting, byNumber, closed, unknown, malformed]) {
        expect(answer.status).toBe(404)
        expect(answer.data).toEqual(closed.data)
        // Nothing of the shop: no name, no status
        expect(JSON.stringify(answer.data)).not.toMatch(/Atölye|closed|provisioning/)
        expect(answer.ms).toBeGreaterThanOrEqual(290)
      }
      expect(open.ms).toBeGreaterThanOrEqual(290)
    })

    it("looks nothing up once deployed (adr/0091: the entry page builds the address itself)", async () => {
      const shop = await runningShop(9252)
      await tenantsIn(getContainer()).updateTenants({ id: shop.id, status: "active" })
      expect((await entry(shop.slug)).status).toBe(200)
      const before = process.env["NODE_ENV"]
      process.env["NODE_ENV"] = "production"
      try {
        expect((await entry(shop.slug)).status).toBe(404)
      } finally {
        process.env["NODE_ENV"] = before
      }
    })

    it("counts the questions per address", async () => {
      const answers: number[] = []
      for (let i = 0; i < 21; i++) {
        const answer = await http.get(
          `/public/shop-entry/shop${String(i).padStart(5, "0")}`,
          anyStatus
        )
        answers.push(answer.status)
      }
      expect(answers).toContain(429)
    })
  },
})
