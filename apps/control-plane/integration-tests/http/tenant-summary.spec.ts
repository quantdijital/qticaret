import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { Ed25519Signer } from "@qticaret/server-kit"
import { SUPPORT_DESK_PATHS, supportOneResponseSchema } from "@qticaret/types/control-plane"
import { PROVISIONING_MODULE } from "../../src/modules/provisioning"
import type ProvisioningModuleService from "../../src/modules/provisioning/service"
import { TENANTS_MODULE } from "../../src/modules/tenants"
import type TenantsModuleService from "../../src/modules/tenants/service"
import { ensureSigningKey, shopKey, signedPost } from "../helpers/fleet"
import { anyStatus, makeMember, stepUp } from "../helpers/staff"
import type { HttpClient, Member } from "../helpers/staff"
import { auditRows, client, makeTenant } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

const PORT = 9278

interface Summary {
  support: { open: number; waiting: number; unread: number; oldest_waiting_at: string | null }
  support_access: {
    at: string
    by: string | null
    minutes: number | null
    expires_at: string | null
  } | null
}

/**
 * Stage two of the panel's redesign: the shop page's summary
 * (`GET /admin/cp/tenants/:id/summary`, every role): the shop's own open
 * support requests in counts, and its last support access into its
 * panel, nothing more (no subject, no reason), and its read not recorded.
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
      await ensureSigningKey(getContainer())
    })

    /** A live shop with a panel to enter (the fake provisioner's port). */
    async function liveShop(): Promise<{ id: string; signer: Ed25519Signer }> {
      const tenant = await makeTenant(http, operator)
      const now = new Date()
      await getContainer()
        .resolve<ProvisioningModuleService>(PROVISIONING_MODULE)
        .createProvisioningRuns([
          {
            tenant_id: tenant.id,
            kind: "create",
            status: "succeeded",
            provider: "fake",
            port: PORT,
            started_at: now,
            finished_at: now,
            heartbeat_at: now,
          },
        ])
      await getContainer()
        .resolve<TenantsModuleService>(TENANTS_MODULE)
        .changeStatus(tenant.id, "active", { reason_code: "provisioned", actor: "system" })
      return { id: tenant.id, signer: await shopKey(getContainer(), tenant.id) }
    }

    async function openRequest(shop: { id: string; signer: Ed25519Signer }, subject: string) {
      const raw = JSON.stringify({
        subject,
        category: "technical",
        body: "Vitrin açılmıyor, dün akşamdan beri.",
        author: { id: "user_01OWNER", name: "Deniz Yılmaz" },
      })
      const answer = await http.post(SUPPORT_DESK_PATHS.requests, raw, {
        ...anyStatus,
        headers: signedPost(SUPPORT_DESK_PATHS.requests, shop.id, shop.signer, raw),
      })
      expect(answer.status).toBe(201)
      return supportOneResponseSchema.parse(answer.data).request
    }

    it("counts this shop's open requests and names its last support access", async () => {
      const shop = await liveShop()
      const other = await liveShop()
      await openRequest(shop, "Vitrin açılmıyor")
      await openRequest(shop, "Kargo etiketi boş")
      // Another shop's request is not this one's
      await openRequest(other, "Fatura unvanı")

      const before = await call.get(`/admin/cp/tenants/${shop.id}/summary`, readonly)
      expect(before.status).toBe(200)
      expect(before.headers["cache-control"]).toBe("no-store")
      const calm = before.data as unknown as Summary
      expect(calm.support).toMatchObject({ open: 2, waiting: 2, unread: 2 })
      expect(typeof calm.support.oldest_waiting_at).toBe("string")
      expect(calm.support_access).toBeNull()

      const granted = await call.post(
        `/admin/cp/tenants/${shop.id}/support-grants`,
        { reason: "Ürün girişi için kurulum desteği", minutes: 15 },
        operator,
        await stepUp(http, operator)
      )
      expect(granted.status).toBe(200)

      const after = (await call.get(`/admin/cp/tenants/${shop.id}/summary`, finance))
        .data as unknown as Summary
      const access = after.support_access
      if (!access) {
        throw new Error("no support access in the summary")
      }
      expect(access.minutes).toBe(15)
      expect(access.by).toBeTruthy()
      expect(new Date(access.expires_at ?? 0).getTime() - new Date(access.at).getTime()).toBe(
        15 * 60_000
      )
      // Nothing of the reason or the grant reaches the answer
      expect(JSON.stringify(after)).not.toContain("kurulum desteği")
      expect(JSON.stringify(after)).not.toContain("grant")

      // The other shop's own counts, and no access into it
      const theirs = (await call.get(`/admin/cp/tenants/${other.id}/summary`, readonly))
        .data as unknown as Summary
      expect(theirs.support.open).toBe(1)
      expect(theirs.support_access).toBeNull()
    })

    it("answers every role, an unknown shop 404, and leaves no audit row for the read", async () => {
      const shop = await liveShop()
      for (const member of [operator, finance, readonly]) {
        expect((await call.get(`/admin/cp/tenants/${shop.id}/summary`, member)).status).toBe(200)
      }
      expect((await call.get("/admin/cp/tenants/ten_missing/summary", readonly)).status).toBe(404)
      const rows = await auditRows(getContainer(), {
        action: "GET /admin/cp/tenants/:id/summary",
        resource_id: shop.id,
      })
      expect(rows).toHaveLength(0)
    })

    it("refuses without a session", async () => {
      const shop = await liveShop()
      const answer = await http.get(`/admin/cp/tenants/${shop.id}/summary`, anyStatus)
      expect(answer.status).toBe(401)
    })
  },
})
