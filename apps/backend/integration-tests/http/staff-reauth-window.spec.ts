import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { setUpTotp } from "../helpers/mfa"
import { adminOrigin, authOrigin, keyOf, sessionCookie } from "../helpers/staff-account"
import type { Answer } from "../helpers/staff-account"
import { totp } from "../helpers/totp"

jest.setTimeout(120 * 1000)

const proof = (method: string, secret: string) => ({
  "x-reauth-method": method,
  "x-reauth-secret": encodeURIComponent(secret),
})

/**
 * adr/0040 Ek 2026-12-07: one proof covers the panel session's next quarter
 * hour; the password counts with 2FA on; the strict changes ask a fresh
 * code every time.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const post = (url: string, body: unknown, headers: Record<string, string>) =>
      settle(http.post<Answer>(url, body, { headers }))
    /** A panel sign-in: the session cookie, as a browser sends it back with its origin. */
    const openSession = async (bearer: Record<string, string>) => ({
      cookie: sessionCookie(await http.post("/auth/session", {}, { headers: bearer })),
      origin: adminOrigin(),
    })
    const hook = (n: number) => ({
      url: `https://erp.example.com/qt/${String(n)}`,
      events: ["order.placed"],
    })

    it("asks a session once for the ordinary changes; another session, or a bearer, again", async () => {
      const owner = await createAdminUser(http, getContainer())
      const here = await openSession(owner.plain)
      const there = await openSession(owner.plain)

      const first = await post("/admin/webhooks", hook(1), {
        ...here,
        ...proof("password", owner.password),
      })
      const second = await post("/admin/webhooks", hook(2), here)
      const elsewhere = await post("/admin/webhooks", hook(3), there)
      const bearer = await post("/admin/webhooks", hook(4), owner.plain)
      // A strict change is never covered: a new key asks every time
      const key = await post("/admin/api-access", { title: "Depo", scopes: ["orders:read"] }, here)

      expect([first.status, second.status]).toEqual([201, 201])
      expect([elsewhere.status, keyOf(elsewhere.data)]).toEqual([428, "staff.reauth_required"])
      expect(bearer.status).toBe(428)
      expect(key.status).toBe(428)
    })

    it("takes the password with 2FA on for the ordinary changes, only a code for the strict", async () => {
      const owner = await createAdminUser(http, getContainer())
      const { secret, code: setUpCode } = await setUpTotp(http, owner)
      const here = await openSession(owner.plain)
      const code = [1, -1, 0].map((step) => totp(secret, step)).find((each) => each !== setUpCode)

      const ordinary = await post("/admin/webhooks", hook(5), {
        ...here,
        ...proof("password", owner.password),
      })
      const bankByPassword = await post(
        "/admin/platform-settings/bank_transfer",
        { enabled: false },
        { ...here, ...proof("password", owner.password) }
      )
      const bankByCode = await post(
        "/admin/platform-settings/bank_transfer",
        { enabled: false },
        { ...here, ...proof("totp", code ?? "") }
      )

      expect(ordinary.status).toBe(201)
      expect([bankByPassword.status, keyOf(bankByPassword.data)]).toEqual([
        428,
        "staff.reauth_code_required",
      ])
      expect(bankByCode.status).toBe(200)
    })

    it("ends the windows when the member's 2FA is turned on", async () => {
      const owner = await createAdminUser(http, getContainer())
      const here = await openSession(owner.plain)
      await post("/admin/webhooks", hook(6), { ...here, ...proof("password", owner.password) })
      const covered = await post("/admin/webhooks", hook(7), here)

      const started = await http.post<{ mfa_factor: { id: string }; secret: string }>(
        "/auth/mfa/factors",
        { provider: "totp", label: "Panel" },
        { headers: { cookie: here.cookie, origin: authOrigin() } }
      )
      const enabled = await post(
        `/auth/mfa/factors/${started.data.mfa_factor.id}/verify`,
        { code: totp(started.data.secret) },
        { cookie: here.cookie, origin: authOrigin(), ...proof("password", owner.password) }
      )
      const after = await post("/admin/webhooks", hook(8), here)

      expect(covered.status).toBe(201)
      expect(enabled.status).toBe(200)
      expect(after.status).toBe(428)
    })

    it("ends a member's windows when the owner changes their role", async () => {
      const owner = await createAdminUser(http, getContainer())
      const member = await createAdminUser(http, getContainer(), "admin")
      const theirs = await openSession(member.plain)
      await post("/admin/webhooks", hook(9), { ...theirs, ...proof("password", member.password) })
      const covered = await post("/admin/webhooks", hook(10), theirs)

      const reassigned = await post(
        `/admin/staff/members/${member.userId}`,
        { role: "admin" },
        owner.plain
      )
      const after = await post("/admin/webhooks", hook(11), theirs)

      expect(covered.status).toBe(201)
      expect(reassigned.status).toBe(200)
      expect(after.status).toBe(428)
    })
  },
})
