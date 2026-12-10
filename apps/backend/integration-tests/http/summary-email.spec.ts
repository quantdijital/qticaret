import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { summaryOffToken } from "../../src/lib/messaging/summary/token"
import { AUDIT_LOG_MODULE } from "../../src/modules/audit-log"
import type AuditLogModuleService from "../../src/modules/audit-log/service"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import type MessagingModuleService from "../../src/modules/messaging/service"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient, RequestConfig } from "../helpers/http"
import { settle } from "../helpers/http"
import { caller, useFakeMail } from "../helpers/staff-account"

jest.setTimeout(120 * 1000)

interface Mine {
  summary: { subscribed: boolean; chosen: boolean | null; locale: "tr" | "en" }
  shop: { mode: string; hour: number; weekday: number }
}

const TEXT = { responseType: "text" } as RequestConfig
const FORM = { headers: { "content-type": "application/x-www-form-urlencoded" } }

/**
 * The summary e-mail (Özet e-postası): the shop's schedule is written by
 * those who write the notifications, a member's own switch by that member
 * alone, a sample goes to the caller only (a few a quarter hour), and the
 * mail's signed link turns that one member's summary off after a click.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = (headers: Record<string, string>) => caller(http, headers)
    const { mail, mailTo } = useFakeMail()
    const summaries = () => mail().messages.filter((each) => each.template === "staff_summary")

    it("lets the notifications' writers set the schedule, the others read their own", async () => {
      const owner = await createAdminUser(http, getContainer(), "owner")
      const operations = await createAdminUser(http, getContainer(), "operations")
      const readonly = await createAdminUser(http, getContainer(), "readonly")
      const body = { summary_mode: "daily", summary_hour: 9 }

      const byOperations = await call(operations.headers).post(
        "/admin/platform-settings/notifications",
        body
      )
      const byReadonly = await call(readonly.headers).post(
        "/admin/platform-settings/notifications",
        body
      )
      const byOwner = await call(owner.headers).post("/admin/platform-settings/notifications", body)
      const seen = await call(readonly.plain).get<Mine>("/admin/staff/me/summary-email")

      expect(byOperations.status).toBe(403)
      expect(byReadonly.status).toBe(403)
      expect(byOwner.status).toBe(200)
      expect(seen.status).toBe(200)
      expect(seen.data.shop).toEqual({ mode: "daily", hour: 9, weekday: 1 })
    })

    it("keeps each member's own switch: owners on by default, the others by their word", async () => {
      const owner = await createAdminUser(http, getContainer(), "owner")
      const member = await createAdminUser(http, getContainer(), "operations")
      const mine = (headers: Record<string, string>) =>
        call(headers).get<Mine>("/admin/staff/me/summary-email")

      const ownerBefore = await mine(owner.plain)
      const memberBefore = await mine(member.plain)
      const empty = await call(member.plain).post("/admin/staff/me/summary-email", {})
      const foreign = await call(member.plain).post("/admin/staff/me/summary-email", {
        subscribed: true,
        user_id: owner.userId,
      })
      const saved = await call(member.plain).post<Mine>("/admin/staff/me/summary-email", {
        subscribed: true,
        locale: "en",
      })
      const ownerAfter = await mine(owner.plain)
      const signedOut = await call({}).get("/admin/staff/me/summary-email")

      expect(ownerBefore.data.summary).toEqual({ subscribed: true, chosen: null, locale: "tr" })
      expect(memberBefore.data.summary).toEqual({ subscribed: false, chosen: null, locale: "tr" })
      expect(empty.status).toBe(400)
      expect(foreign.status).toBe(400)
      expect(saved.status).toBe(200)
      expect(saved.data.summary).toEqual({ subscribed: true, chosen: true, locale: "en" })
      // Nobody else's row moved
      expect(ownerAfter.data.summary).toEqual(ownerBefore.data.summary)
      expect(signedOut.status).toBe(401)
    })

    it("sends a sample to the caller alone, a few a quarter hour", async () => {
      const owner = await createAdminUser(http, getContainer(), "owner")
      const member = await createAdminUser(http, getContainer(), "readonly")
      const sample = () =>
        call(member.plain).post<{ sent: boolean }>("/admin/staff/me/summary-email/test", {
          kind: "weekly",
        })

      const first = await sample()
      const [mailed] = await mailTo(member.email, "staff_summary")
      const second = await sample()
      const third = await sample()
      const fourth = await sample()

      expect(first.status).toBe(200)
      expect(first.data).toEqual({ sent: true })
      expect(mailed?.to).toEqual([member.email])
      expect(summaries().filter((each) => each.to.includes(owner.email))).toEqual([])
      expect([second.status, third.status]).toEqual([200, 200])
      expect(fourth.status).toBe(429)
    })

    it("turns that member's summary off from the mail's link, after a click", async () => {
      const owner = await createAdminUser(http, getContainer(), "owner")
      const other = await createAdminUser(http, getContainer(), "owner")
      const token = summaryOffToken(owner.userId)
      const mine = (headers: Record<string, string>) =>
        call(headers).get<Mine>("/admin/staff/me/summary-email")

      const opened = await settle(http.get<string>(`/summary-email/off?t=${token}`, TEXT))
      const afterOpen = await mine(owner.plain)
      const forged = await settle(
        http.get<string>(
          `/summary-email/off?t=${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`,
          TEXT
        )
      )
      const forgedPost = await settle(
        http.post<string>(`/summary-email/off?t=${other.userId}.${"a".repeat(43)}`, "", {
          ...FORM,
          ...TEXT,
        })
      )
      const clicked = await settle(
        http.post<string>(`/summary-email/off?t=${token}`, "", { ...FORM, ...TEXT })
      )
      const again = await settle(
        http.post<string>(`/summary-email/off?t=${token}`, "", { ...FORM, ...TEXT })
      )
      const after = await mine(owner.plain)
      const otherAfter = await mine(other.plain)

      // Opening the link (a mail scanner) changes nothing
      expect(opened.status).toBe(200)
      expect(opened.data).toContain("<form")
      expect(opened.data).not.toContain(owner.email)
      expect(afterOpen.data.summary.subscribed).toBe(true)
      expect(forged.status).toBe(400)
      expect(forgedPost.status).toBe(400)
      expect(clicked.status).toBe(200)
      expect(clicked.data).not.toContain(owner.email)
      expect(again.status).toBe(200)
      expect(after.data.summary).toMatchObject({ subscribed: false, chosen: false })
      expect(otherAfter.data.summary.subscribed).toBe(true)
    })

    it("forgets a member's summary row when they leave the team, and audits the link", async () => {
      const owner = await createAdminUser(http, getContainer(), "owner")
      const leaver = await createAdminUser(http, getContainer(), "admin")
      const messaging = getContainer().resolve<MessagingModuleService>(MESSAGING_MODULE)
      await call(leaver.plain).post("/admin/staff/me/summary-email", { subscribed: true })
      await settle(
        http.post<string>(`/summary-email/off?t=${summaryOffToken(leaver.userId)}`, "", {
          ...FORM,
          ...TEXT,
        })
      )
      const audited = await getContainer()
        .resolve<AuditLogModuleService>(AUDIT_LOG_MODULE)
        .listAuditEntries({ action: "messaging.summary_off_by_link", actor_id: leaver.userId })
      const before = await messaging.summaryPrefsOf([leaver.userId])

      const removed = await settle(
        http.delete(`/admin/staff/members/${leaver.userId}`, { headers: owner.headers })
      )
      const after = await messaging.summaryPrefsOf([leaver.userId])

      expect(audited).toHaveLength(1)
      expect(audited[0]).toMatchObject({ actor_type: "link", resource_id: leaver.userId })
      expect(before.has(leaver.userId)).toBe(true)
      expect(removed.status).toBeLessThan(300)
      expect(after.size).toBe(0)
    })

    it("refuses a link once its member is off the team, saying nothing more", async () => {
      // A well-formed, correctly signed id that is nobody on the team
      const token = summaryOffToken(`user_01J${"Z".repeat(23)}`)
      const opened = await settle(http.get<string>(`/summary-email/off?t=${token}`, TEXT))
      const clicked = await settle(
        http.post<string>(`/summary-email/off?t=${token}`, "", { ...FORM, ...TEXT })
      )
      const junk = await settle(
        http.post<string>("/summary-email/off?t=abc", "", { ...FORM, ...TEXT })
      )

      // The page cannot tell a stranger from a forgery: the same refusal
      expect(opened.status).toBe(200)
      expect(clicked.status).toBe(400)
      expect(junk.status).toBe(400)
      expect(clicked.data).toBe(junk.data)
    })
  },
})
