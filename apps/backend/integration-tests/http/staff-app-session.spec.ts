import { randomUUID } from "node:crypto"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { STAFF_APP_SESSION_MODULE } from "../../src/modules/staff-app-session"
import type StaffAppSessionModuleService from "../../src/modules/staff-app-session/service"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { setUpTotp } from "../helpers/mfa"
import { keyOf } from "../helpers/staff-account"
import type { Answer } from "../helpers/staff-account"

jest.setTimeout(120 * 1000)

interface AppTokens extends Answer {
  access_token: string
  refresh_token: string
  expires_in: number
  session_id: string
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

/**
 * adr/0094 Ek 2026-12-11: the staff app trades a fresh sign-in token for a
 * quarter-hour access token and a rotating refresh token; each app request
 * reads its session, so a sign-out, a reuse, a password change, "end
 * others" or leaving the team stops the next request.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const post = <T = Answer>(url: string, body: unknown, headers: Record<string, string> = {}) =>
      settle(http.post<T & Answer>(url, body, { headers }))
    const get = (url: string, headers: Record<string, string>) =>
      settle(http.get<Answer>(url, { headers }))

    /** A member signed in to the app: their sign-in headers and an open app session. */
    async function signedIn(role: "owner" | "operations" = "owner") {
      const member = await createAdminUser(http, getContainer(), role)
      const opened = await post<AppTokens>(
        "/auth/app-session",
        { device_label: "iPhone 15" },
        member.plain
      )
      expect(opened.status).toBe(201)
      return { member, app: opened.data }
    }

    const refresh = (token: string) =>
      post<AppTokens>("/auth/app-refresh", { refresh_token: token })

    /** The member signs in again: a sign-in token opens one app session only (PR #735 review D1). */
    async function signInAgain(member: { email: string; password: string }) {
      // Medusa's sign-in token has no random part: one of another second
      await new Promise((resolve) => setTimeout(resolve, 1100))
      const login = await http.post<{ token: string }>("/auth/user/emailpass", {
        email: member.email,
        password: member.password,
      })
      return bearer(login.data.token)
    }

    const sessions = () =>
      getContainer().resolve<StaffAppSessionModuleService>(STAFF_APP_SESSION_MODULE)

    const endReasonOf = async (id: string) => {
      const [row] = await sessions().listStaffAppSessions(
        { id },
        { select: ["revoked_reason"], take: 1 }
      )
      return row?.revoked_reason ?? null
    }

    it("opens a session whose access token works on the admin API and rotates on refresh", async () => {
      const { app } = await signedIn()

      const me = await get("/admin/staff/me", bearer(app.access_token))
      const rotated = await refresh(app.refresh_token)
      const meAgain = await get("/admin/staff/me", bearer(rotated.data.access_token))

      expect(app.expires_in).toBe(900)
      expect(me.status).toBe(200)
      expect(rotated.status).toBe(200)
      expect(rotated.data.session_id).toBe(app.session_id)
      expect(rotated.data.refresh_token).not.toBe(app.refresh_token)
      expect(meAgain.status).toBe(200)
    })

    it("gives an access token that lives a quarter hour (PR #735 review)", async () => {
      const { app } = await signedIn()
      const [, payload = ""] = app.access_token.split(".")
      const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
        iat?: number
        exp?: number
      }

      expect(typeof claims.iat).toBe("number")
      expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(900)
    })

    it("exchanges a sign-in token once: the second exchange is refused (PR #735 review D1)", async () => {
      const { member } = await signedIn()

      const again = await post("/auth/app-session", { device_label: "iPad" }, member.plain)

      expect([again.status, keyOf(again.data)]).toEqual([401, "staff_app.sign_in_required"])
    })

    it("opens no session with a sign-in token still waiting for its 2FA code (PR #735 review)", async () => {
      const member = await createAdminUser(http, getContainer(), "operations")
      const before = process.env["ADMIN_MFA"]
      process.env["ADMIN_MFA"] = "on"
      try {
        await setUpTotp(http, member)
        const login = await http.post<{ token: string; mfa_challenge?: { id: string } }>(
          "/auth/user/emailpass",
          { email: member.email, password: member.password }
        )

        const opened = await post("/auth/app-session", {}, bearer(login.data.token))

        expect(login.data.mfa_challenge).toBeDefined()
        // Medusa refuses it before our layer (requireMfa, 2.20+), as on every authenticated route
        expect([401, 403]).toContain(opened.status)
        expect(await sessions().listStaffAppSessions({ user_id: member.userId })).toHaveLength(0)
      } finally {
        process.env["ADMIN_MFA"] = before ?? "off"
      }
    })

    it("ends the whole family when an old refresh token comes back", async () => {
      const { app } = await signedIn()
      const rotated = await refresh(app.refresh_token)

      const reused = await refresh(app.refresh_token)
      const current = await refresh(rotated.data.refresh_token)
      const request = await get("/admin/staff/me", bearer(rotated.data.access_token))

      expect([reused.status, keyOf(reused.data)]).toEqual([401, "staff_app.refresh_invalid"])
      expect(current.status).toBe(401)
      expect([request.status, keyOf(request.data)]).toEqual([401, "staff_app.session_ended"])
    })

    it("answers an unknown token 401 without ending the session it names", async () => {
      const { app } = await signedIn()
      const guessed = `${app.refresh_token.split(".").slice(0, 2).join(".")}.${"A".repeat(43)}`

      const refused = await refresh(guessed)
      const stillOpen = await get("/admin/staff/me", bearer(app.access_token))

      expect(refused.status).toBe(401)
      expect(stillOpen.status).toBe(200)
    })

    it("lets no app token open another session, refresh into a Medusa token or a cookie", async () => {
      const { app } = await signedIn()

      const another = await post("/auth/app-session", {}, bearer(app.access_token))
      const medusaRefresh = await post("/auth/token/refresh", {}, bearer(app.access_token))
      const cookie = await post("/auth/session", {}, bearer(app.access_token))

      expect([another.status, keyOf(another.data)]).toEqual([401, "staff_app.sign_in_required"])
      expect(medusaRefresh.status).toBe(401)
      expect(cookie.status).toBe(401)
    })

    it("turns no plain staff token into a fresh one through Medusa's refresh (adr/0094 Ek §7.1)", async () => {
      const member = await createAdminUser(http, getContainer(), "operations")

      const refreshed = await post("/auth/token/refresh", {}, member.plain)

      expect([refreshed.status, keyOf(refreshed.data)]).toEqual([401, "staff.token_refresh_closed"])
    })

    it("signs out: the access token and the refresh token stop at once", async () => {
      const { app } = await signedIn()

      const out = await settle(
        http.delete<Answer>("/auth/app-session", { headers: bearer(app.access_token) })
      )
      const request = await get("/admin/staff/me", bearer(app.access_token))
      const refreshed = await refresh(app.refresh_token)

      expect(out.status).toBe(200)
      expect(request.status).toBe(401)
      expect(refreshed.status).toBe(401)
    })

    it("keeps the app session asking and ends the others with a password change", async () => {
      const { member, app } = await signedIn("operations")
      const other = await post<AppTokens>("/auth/app-session", {}, await signInAgain(member))

      const counted = await get("/admin/staff/me/sessions", bearer(app.access_token))
      const changed = await post(
        "/admin/staff/me/password",
        { current_password: member.password, new_password: randomUUID() },
        bearer(app.access_token)
      )
      const here = await get("/admin/staff/me", bearer(app.access_token))
      const there = await get("/admin/staff/me", bearer(other.data.access_token))
      const thereRefresh = await refresh(other.data.refresh_token)

      expect(counted.data).toMatchObject({ app: 2 })
      expect(changed.status).toBe(200)
      expect(here.status).toBe(200)
      expect(there.status).toBe(401)
      expect(thereRefresh.status).toBe(401)
    })

    it("refuses a session opened before the password changed even if ending it failed (PR #735 review O2)", async () => {
      const { app } = await signedIn("operations")
      const open = await sessions().openSession(app.session_id)
      const auth = getContainer().resolve(Modules.AUTH)
      const identity = await auth.retrieveAuthIdentity(open?.auth_identity_id ?? "")
      // The password changed after the session opened, and its end never happened
      await auth.updateAuthIdentities({
        id: identity.id,
        app_metadata: {
          ...(identity.app_metadata ?? {}),
          password_changed_at: new Date(Date.now() + 5000).toISOString(),
        },
      })

      const refreshed = await refresh(app.refresh_token)
      const request = await get("/admin/staff/me", bearer(app.access_token))

      expect([refreshed.status, keyOf(refreshed.data)]).toEqual([401, "staff_app.refresh_invalid"])
      expect([request.status, keyOf(request.data)]).toEqual([401, "staff_app.session_ended"])
      // The refresh ended it, as the password change should have
      expect(await endReasonOf(app.session_id)).toBe("password_change")
    })

    it("ends every app session of a member whose 2FA the owner resets (PR #735 review O1)", async () => {
      const owner = await createAdminUser(http, getContainer())
      const { member, app } = await signedIn("operations")
      const other = await post<AppTokens>("/auth/app-session", {}, await signInAgain(member))

      const reset = await post(`/admin/staff/members/${member.userId}/reset-mfa`, {}, owner.headers)
      const request = await get("/admin/staff/me", bearer(app.access_token))
      const refreshed = await refresh(app.refresh_token)
      const otherRefreshed = await refresh(other.data.refresh_token)

      expect(reset.status).toBe(200)
      expect(request.status).toBe(401)
      expect(refreshed.status).toBe(401)
      expect(otherRefreshed.status).toBe(401)
      expect(await endReasonOf(app.session_id)).toBe("mfa_reset")
    })

    it('keeps the app session asking and ends the others with "end other sessions"', async () => {
      const { member, app } = await signedIn()
      const other = await post<AppTokens>("/auth/app-session", {}, await signInAgain(member))
      // A strict change: the password every time (no 2FA here)
      const proof = { "x-reauth-method": "password", "x-reauth-secret": member.password }

      const ended = await post<{ ended: number }>(
        "/admin/staff/me/sessions/end-others",
        {},
        {
          ...bearer(app.access_token),
          ...proof,
        }
      )
      const here = await get("/admin/staff/me", bearer(app.access_token))
      const there = await get("/admin/staff/me", bearer(other.data.access_token))

      expect(ended.status).toBe(200)
      expect(ended.data.ended).toBeGreaterThanOrEqual(1)
      expect(here.status).toBe(200)
      expect(there.status).toBe(401)
    })

    it("ends a member's app sessions when they leave the team", async () => {
      const owner = await createAdminUser(http, getContainer())
      const { member, app } = await signedIn("operations")

      const removed = await settle(
        http.delete(`/admin/staff/members/${member.userId}`, { headers: owner.headers })
      )
      const refreshed = await refresh(app.refresh_token)

      expect(removed.status).toBe(200)
      expect(refreshed.status).toBe(401)
    })

    it("keeps the app's step-up window for its own session; a plain bearer is asked again", async () => {
      const { member, app } = await signedIn()
      // An ordinary change behind the step-up: a request nobody made, so past
      // the step-up it is the route's own 404, never a 428
      const erase = (headers: Record<string, string>) =>
        post("/admin/privacy-requests/preq_yok/erase", {}, headers)
      const proof = { "x-reauth-method": "password", "x-reauth-secret": member.password }

      const first = await erase({ ...bearer(app.access_token), ...proof })
      const second = await erase(bearer(app.access_token))
      const plain = await erase(member.plain)

      expect([first.status, second.status]).not.toContain(428)
      expect(plain.status).toBe(428)
    })
  },
})
