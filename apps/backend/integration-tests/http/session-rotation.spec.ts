import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { sessionCookie as sessionCookieName } from "../../src/lib/session-cookie"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient, HttpResponse } from "../helpers/http"
import { settle } from "../helpers/http"
import { adminOrigin, sessionCookie } from "../helpers/staff-account"

jest.setTimeout(120 * 1000)

const setCookies = (response: HttpResponse<unknown>): string[] => {
  const header = response.headers["set-cookie"]
  return Array.isArray(header) ? header : header ? [header] : []
}

/**
 * adr/0091 Ek 2026-12-02 §4.1, open point 3: no session cookie before a
 * sign-in, and a sign-in opens its session on a fresh id, so an id planted
 * or seen before it (a sibling subdomain's cookie) holds nothing after.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const me = (cookie: string) =>
      settle(http.get<{ user?: { id: string } }>("/admin/users/me", { headers: { cookie } }))
    /** `POST /auth/session` as the panel sends it, with the browser's cookie when it has one. */
    const openSession = (bearer: Record<string, string>, cookie?: string) =>
      settle(
        http.post(
          "/auth/session",
          {},
          { headers: { ...bearer, ...(cookie ? { cookie, origin: adminOrigin() } : {}) } }
        )
      )

    it("sets no session cookie before a sign-in (Medusa's saveUninitialized: false)", async () => {
      const staff = await createAdminUser(http, getContainer())
      const answers = await Promise.all([
        settle(http.get("/admin/users/me")),
        settle(http.get("/auth/session")),
        settle(http.post("/auth/user/emailpass", { email: staff.email, password: "wrong" })),
        settle(http.post("/auth/user/emailpass", { email: staff.email, password: staff.password })),
      ])

      for (const answer of answers) {
        expect(setCookies(answer).filter((c) => c.startsWith(`${sessionCookieName()}=`))).toEqual(
          []
        )
      }
    })

    it("names the session cookie as medusa-config does (plain in tests)", async () => {
      const staff = await createAdminUser(http, getContainer())
      const opened = await openSession(staff.plain)

      expect(opened.status).toBe(200)
      expect(sessionCookie(opened)).toMatch(/^connect\.sid=/)
    })

    it("gives a session id held before the sign-in nothing once someone else signs in on it", async () => {
      const planter = await createAdminUser(http, getContainer())
      const victim = await createAdminUser(http, getContainer())
      // The planter's own valid session id, as a sibling subdomain would toss it
      const planted = sessionCookie(await openSession(planter.plain))
      expect((await me(planted)).data.user?.id).toBe(planter.userId)

      const signIn = await openSession(victim.plain, planted)
      const fresh = sessionCookie(signIn)

      expect(signIn.status).toBe(200)
      expect(fresh).not.toBe("")
      expect(fresh).not.toBe(planted)
      expect((await me(fresh)).data.user?.id).toBe(victim.userId)
      // The planted id was destroyed: it opens neither the victim's sign-in nor the planter's
      expect((await me(planted)).status).toBe(401)
    })

    it("renews the id when the same person opens the session again (after the 2FA code)", async () => {
      const staff = await createAdminUser(http, getContainer())
      const first = sessionCookie(await openSession(staff.plain))

      const second = sessionCookie(await openSession(staff.plain, first))

      expect(second).not.toBe(first)
      expect((await me(second)).data.user?.id).toBe(staff.userId)
      expect((await me(first)).status).toBe(401)
    })

    it("keeps the session when the sign-in is refused", async () => {
      const staff = await createAdminUser(http, getContainer())
      const held = sessionCookie(await openSession(staff.plain))

      const refused = await openSession({ authorization: "Bearer not-a-token" }, held)

      expect(refused.status).toBe(401)
      expect((await me(held)).data.user?.id).toBe(staff.userId)
    })
  },
})
