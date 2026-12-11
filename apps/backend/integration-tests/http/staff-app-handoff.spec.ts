import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { signRequest } from "@qticaret/server-kit"
import type { Ed25519Signer } from "@qticaret/server-kit"
import { SHOP_APP_SIGN_IN_PATH, STAFF_APP_HANDOFF_PATH } from "@qticaret/types/control-plane"
import type { AppSignInShopAnswer } from "@qticaret/types/control-plane"
import { TENANT_ID } from "@qticaret/types/control-plane/testing"
import { handoffHash } from "../../src/lib/staff/app-session/handoff"
import { STAFF_APP_SESSION_MODULE } from "../../src/modules/staff-app-session"
import type StaffAppSessionModuleService from "../../src/modules/staff-app-session/service"
import { createAdminUser } from "../helpers/admin"
import { cp, managedForThisFile, shop } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { setUpTotp } from "../helpers/mfa"
import { keyOf } from "../helpers/staff-account"
import type { Answer } from "../helpers/staff-account"

jest.setTimeout(120 * 1000)

interface Redeemed extends Answer {
  token?: string
  mfa_required?: boolean
  mfa_challenge?: { id: string; methods: string[] }
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

/**
 * adr/0094 Ek 2026-12-11b: the one-step sign-in. The control plane asks
 * the shop, signed, whether an address and password are a team member's;
 * the shop answers a handoff, and the app redeems it once, within a
 * minute, for Medusa's own sign-in answer, then opens its app session as
 * after any sign-in. The shop is managed only inside this file.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    managedForThisFile()

    /** The control plane's ask: the exact bytes it signs are the bytes it sends. */
    const ask = (credentials: { email: string; password: string }, signer: Ed25519Signer = cp) => {
      const body = JSON.stringify(credentials)
      const headers = signRequest({
        method: "POST",
        path: SHOP_APP_SIGN_IN_PATH,
        tenantId: TENANT_ID,
        body,
        signer,
      })
      return settle(
        http.post<AppSignInShopAnswer & Answer>(SHOP_APP_SIGN_IN_PATH, body, {
          headers: { ...headers, "content-type": "application/json" },
        })
      )
    }

    const redeem = (handoff: string) =>
      settle(http.post<Redeemed>(STAFF_APP_HANDOFF_PATH, { handoff }))

    const handoffs = () =>
      getContainer().resolve<StaffAppSessionModuleService>(STAFF_APP_SESSION_MODULE)

    it("answers a handoff for a member's password; redeemed once, it opens an app session", async () => {
      const member = await createAdminUser(http, getContainer())

      const asked = await ask({ email: member.email, password: member.password })
      expect(asked.status).toBe(200)
      expect(asked.data.mfa_required).toBe(false)

      const first = await redeem(asked.data.handoff)
      const again = await redeem(asked.data.handoff)
      expect(first.status).toBe(200)
      expect(typeof first.data.token).toBe("string")
      expect([again.status, keyOf(again.data)]).toEqual([401, "staff_app.handoff_invalid"])

      const opened = await settle(
        http.post<Answer>(
          "/auth/app-session",
          { device_label: "iPhone 15" },
          { headers: bearer(first.data.token ?? "") }
        )
      )
      expect(opened.status).toBe(201)
    })

    it("answers one and the same 401 for a wrong password, and makes no handoff", async () => {
      const member = await createAdminUser(http, getContainer())

      const asked = await ask({ email: member.email, password: `${member.password}-wrong` })

      expect([asked.status, keyOf(asked.data)]).toEqual([401, "staff_app.sign_in_failed"])
      expect(await handoffs().listStaffAppHandoffs({ user_id: member.userId })).toHaveLength(0)
    })

    it("refuses an ask not signed by the control plane", async () => {
      const member = await createAdminUser(http, getContainer())

      const asked = await ask({ email: member.email, password: member.password }, shop)

      expect([asked.status, keyOf(asked.data)]).toEqual([401, "signature.invalid"])
    })

    it("refuses an expired handoff and one it never made", async () => {
      const member = await createAdminUser(http, getContainer())
      const asked = await ask({ email: member.email, password: member.password })
      const [row] = await handoffs().listStaffAppHandoffs({
        handoff_hash: handoffHash(asked.data.handoff),
      })
      await handoffs().updateStaffAppHandoffs({
        id: row?.id ?? "",
        expires_at: new Date(Date.now() - 1000),
      })

      const expired = await redeem(asked.data.handoff)
      const unknown = await redeem(`qth1.${"A".repeat(43)}`)

      expect([expired.status, keyOf(expired.data)]).toEqual([401, "staff_app.handoff_invalid"])
      expect([unknown.status, keyOf(unknown.data)]).toEqual([401, "staff_app.handoff_invalid"])
    })

    it("hands a member with 2FA the shop's own challenge, as Medusa's sign-in does", async () => {
      const member = await createAdminUser(http, getContainer(), "operations")
      const before = process.env["ADMIN_MFA"]
      process.env["ADMIN_MFA"] = "on"
      try {
        await setUpTotp(http, member)

        const asked = await ask({ email: member.email, password: member.password })
        const redeemed = await redeem(asked.data.handoff)

        expect(asked.status).toBe(200)
        expect(asked.data.mfa_required).toBe(true)
        expect(redeemed.status).toBe(200)
        expect(redeemed.data.mfa_required).toBe(true)
        expect(redeemed.data.mfa_challenge).toBeDefined()
        expect(typeof redeemed.data.token).toBe("string")
      } finally {
        process.env["ADMIN_MFA"] = before ?? "off"
      }
    })
  },
})
