import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { AUDIT_LOG_MODULE } from "../../src/modules/audit-log"
import type AuditLogModuleService from "../../src/modules/audit-log/service"
import { createAdminUser } from "../helpers/admin"
import { eventually } from "../helpers/eventually"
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
 * proof every time, with 2FA on a code.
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
    // An ordinary change behind the step-up: a request nobody made, so past the
    // step-up it is the route's own 404, never a 428
    const erase = (headers: Record<string, string>) =>
      post("/admin/privacy-requests/preq_yok/erase", {}, headers)
    const hook = { url: "https://erp.example.com/qt", events: ["order.placed"] }

    it("asks a session once for the ordinary changes; another session, or a bearer, again", async () => {
      const owner = await createAdminUser(http, getContainer())
      const here = await openSession(owner.plain)
      const there = await openSession(owner.plain)

      const first = await erase({ ...here, ...proof("password", owner.password) })
      const second = await erase(here)
      const elsewhere = await erase(there)
      const bearer = await erase(owner.plain)

      expect([first.status, second.status]).not.toContain(428)
      expect([elsewhere.status, keyOf(elsewhere.data)]).toEqual([428, "staff.reauth_required"])
      expect(bearer.status).toBe(428)
    })

    it("never covers a strict change: a key, a hook, an invitation, ending other sessions", async () => {
      const owner = await createAdminUser(http, getContainer())
      const here = await openSession(owner.plain)
      await erase({ ...here, ...proof("password", owner.password) })

      const key = await post("/admin/api-access", { title: "Depo", scopes: ["orders:read"] }, here)
      const hooked = await post("/admin/webhooks", hook, here)
      const invite = await post(
        "/admin/staff/invites",
        { email: `yeni.${String(Date.now())}@example.com`, role: "readonly" },
        here
      )
      const others = await post("/admin/staff/me/sessions/end-others", {}, here)
      // Forgetting the mail account: no body, so nothing is validated before the step-up
      const mail = await settle(
        http.delete<Answer>("/admin/integrations/credentials/smtp", { headers: here })
      )
      // Paraşüt connected: the step-up comes before the body is read
      const parasut = await post(
        "/admin/einvoice/parasut",
        { company_id: "123456", code: "yetki-kodu" },
        here
      )

      expect([
        key.status,
        hooked.status,
        invite.status,
        others.status,
        mail.status,
        parasut.status,
      ]).toEqual([428, 428, 428, 428, 428, 428])
    })

    it("takes the password with 2FA on for the ordinary changes, only a code for the strict", async () => {
      const owner = await createAdminUser(http, getContainer())
      const { secret, code: setUpCode } = await setUpTotp(http, owner)
      const here = await openSession(owner.plain)
      const code = [1, -1, 0].map((step) => totp(secret, step)).find((each) => each !== setUpCode)
      const byPassword = { ...here, ...proof("password", owner.password) }

      const ordinary = await erase(byPassword)
      const bank = await post(
        "/admin/platform-settings/bank_transfer",
        { enabled: false },
        byPassword
      )
      const invite = await post(
        "/admin/staff/invites",
        { email: `yeni.${String(Date.now())}@example.com`, role: "readonly" },
        byPassword
      )
      const bankByCode = await post(
        "/admin/platform-settings/bank_transfer",
        { enabled: false },
        { ...here, ...proof("totp", code ?? "") }
      )

      expect(ordinary.status).not.toBe(428)
      expect([bank.status, keyOf(bank.data)]).toEqual([428, "staff.reauth_code_required"])
      expect([invite.status, keyOf(invite.data)]).toEqual([428, "staff.reauth_code_required"])
      expect(bankByCode.status).toBe(200)
    })

    it("notes in the audit entry whether the change came with a proof or in the window", async () => {
      const owner = await createAdminUser(http, getContainer())
      const here = await openSession(owner.plain)
      await erase({ ...here, ...proof("password", owner.password) })
      await erase(here)

      const entries = await eventually(
        () =>
          getContainer()
            .resolve<AuditLogModuleService>(AUDIT_LOG_MODULE)
            .listAuditEntries({ actor_id: owner.userId, kind: "mutation" }),
        (found) => found.filter((entry) => entry.action.includes("/erase")).length >= 2
      )
      const uses = entries
        .filter((entry) => entry.action.includes("/erase"))
        .map((entry) => (entry.changes as { reauth?: string } | null)?.reauth)

      expect(uses.sort()).toEqual(["proof", "window"])
    })

    it("ends the windows when the member's 2FA is turned on", async () => {
      const owner = await createAdminUser(http, getContainer())
      const here = await openSession(owner.plain)
      await erase({ ...here, ...proof("password", owner.password) })
      const covered = await erase(here)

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
      const after = await erase(here)

      expect(covered.status).not.toBe(428)
      expect(enabled.status).toBe(200)
      expect(after.status).toBe(428)
    })

    it("ends a member's windows when the owner changes their role", async () => {
      const owner = await createAdminUser(http, getContainer())
      const member = await createAdminUser(http, getContainer(), "admin")
      const theirs = await openSession(member.plain)
      await erase({ ...theirs, ...proof("password", member.password) })
      const covered = await erase(theirs)

      const reassigned = await post(
        `/admin/staff/members/${member.userId}`,
        { role: "admin" },
        owner.plain
      )
      const after = await erase(theirs)

      expect(covered.status).not.toBe(428)
      expect(reassigned.status).toBe(200)
      expect(after.status).toBe(428)
    })
  },
})
