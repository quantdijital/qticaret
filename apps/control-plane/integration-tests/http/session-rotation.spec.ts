import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { sessionCookie } from "../../src/lib/session-cookie"
import {
  PANEL_ORIGIN,
  anyStatus,
  bearer,
  makeMember,
  signInWithRecoveryCode,
} from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"

jest.setTimeout(180 * 1000)

const sessionCookies = (answer: Answer): string[] => {
  const raw = answer.headers["set-cookie"]
  const all = Array.isArray(raw) ? raw : raw ? [raw] : []
  return all.filter((value) => value.startsWith(`${sessionCookie()}=`))
}

/** The session cookie an answer sets, as a request sends it back ("" when none). */
const cookieOf = (answer: Answer): string => sessionCookies(answer)[0]?.split(";")[0] ?? ""

/**
 * adr/0091 Ek 2026-12-02 §4.1, open point 3: no session cookie before a
 * sign-in, and a sign-in opens its session on a fresh id, so an id planted
 * or seen before it (a sibling subdomain's cookie) holds nothing after.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const me = (cookie: string) =>
      http.get<{ me?: { id: string } }>("/admin/cp/me", { ...anyStatus, headers: { cookie } })
    /** `POST /auth/session` after a sign-in with its code, with the browser's cookie when it has one. */
    const openSession = async (member: Member, cookie?: string) => {
      const token = await signInWithRecoveryCode(http, member)
      return http.post(
        "/auth/session",
        {},
        {
          ...anyStatus,
          headers: { ...bearer(token), ...(cookie ? { cookie, origin: PANEL_ORIGIN } : {}) },
        }
      )
    }

    it("sets no session cookie before a sign-in (Medusa's saveUninitialized: false)", async () => {
      const member = await makeMember(http, getContainer(), "readonly")
      const answers = await Promise.all([
        http.get("/admin/cp/me", anyStatus),
        http.post("/auth/user/emailpass", { email: member.email, password: "wrong" }, anyStatus),
        http.post(
          "/auth/user/emailpass",
          { email: member.email, password: member.password },
          anyStatus
        ),
      ])

      for (const answer of answers) {
        expect(sessionCookies(answer)).toEqual([])
      }
    })

    it("names the session cookie as medusa-config does (plain in tests)", async () => {
      const member = await makeMember(http, getContainer(), "readonly")
      const opened = await openSession(member)

      expect(opened.status).toBe(200)
      expect(cookieOf(opened)).toMatch(/^qt_cp\.sid=/)
    })

    it("gives a session id held before the sign-in nothing once someone else signs in on it", async () => {
      const planter = await makeMember(http, getContainer(), "readonly")
      const victim = await makeMember(http, getContainer(), "finance")
      const planted = cookieOf(await openSession(planter))
      expect((await me(planted)).data.me?.id).toBe(planter.userId)

      const signIn = await openSession(victim, planted)
      const fresh = cookieOf(signIn)

      expect(signIn.status).toBe(200)
      expect(fresh).toMatch(/^qt_cp\.sid=/)
      expect(fresh).not.toBe(planted)
      expect((await me(fresh)).data.me?.id).toBe(victim.userId)
      // The planted id was destroyed: it opens neither the victim's sign-in nor the planter's
      expect((await me(planted)).status).toBe(401)
    })

    it("renews the id when the same member opens the session again", async () => {
      const member = await makeMember(http, getContainer(), "readonly")
      const first = cookieOf(await openSession(member))

      const second = cookieOf(await openSession(member, first))

      expect(second).not.toBe(first)
      expect((await me(second)).data.me?.id).toBe(member.userId)
      expect((await me(first)).status).toBe(401)
    })
    it("keeps the session when the sign-in is refused", async () => {
      const member = await makeMember(http, getContainer(), "readonly")
      const held = cookieOf(await openSession(member))

      const refused = await http.post(
        "/auth/session",
        {},
        {
          ...anyStatus,
          headers: { ...bearer("not-a-token"), cookie: held, origin: PANEL_ORIGIN },
        }
      )

      expect(refused.status).toBe(401)
      expect((await me(held)).data.me?.id).toBe(member.userId)
    })
  },
})
