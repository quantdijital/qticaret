import { moduleIntegrationTestRunner } from "@medusajs/test-utils"
import { STAFF_APP_SESSION_MODULE } from ".."
import type StaffAppSessionModuleService from "../service"

jest.setTimeout(60 * 1000)

/**
 * The session statements against PostgreSQL (adr/0094 Ek 2026-12-11 §2):
 * the conditional rotation, reuse ending the family, the sliding 30 days,
 * the endings and the retention purge. The decisions alone are in
 * service.unit.spec.ts.
 */

const DAY = 24 * 60 * 60 * 1000
const LIFETIME = 30 * DAY

moduleIntegrationTestRunner<StaffAppSessionModuleService>({
  moduleName: STAFF_APP_SESSION_MODULE,
  resolve: "./src/modules/staff-app-session",
  testSuite: ({ service }) => {
    const now = new Date()
    const at = (ms: number) => new Date(now.getTime() + ms)

    let seq = 0
    async function open(fields: { user_id?: string; expires_at?: Date } = {}) {
      seq += 1
      const id = `appses_TEST${String(seq).padStart(10, "0")}`
      await service.createStaffAppSessions({
        id,
        user_id: fields.user_id ?? "user_1",
        auth_identity_id: "authid_1",
        refresh_hash: `hash-${String(seq)}-a`,
        previous_hash: null,
        device_label: "iPhone 15",
        mfa_enabled: true,
        mfa_completed_at: now,
        last_used_at: now,
        opened_at: now,
        expires_at: fields.expires_at ?? at(LIFETIME),
      })
      return { id, first: `hash-${String(seq)}-a` }
    }

    const rotate = (id: string, presented: string, next: string, when: Date) =>
      service.rotate({ id, presented, next, now: when, lifetimeMs: LIFETIME })

    describe("rotate", () => {
      it("rotates once, slides the expiry and keeps the old hash as the previous", async () => {
        const { id, first } = await open()

        const outcome = await rotate(id, first, "next-1", at(DAY))

        expect(outcome).toMatchObject({
          outcome: "rotated",
          session: { id, user_id: "user_1", mfa_enabled: true },
        })
        const [row] = await service.listStaffAppSessions({ id })
        expect(row).toMatchObject({ refresh_hash: "next-1", previous_hash: first })
        expect(new Date(row?.expires_at ?? 0).getTime()).toBe(at(DAY + LIFETIME).getTime())
      })

      it("ends the family when the previous token comes back", async () => {
        const { id, first } = await open()
        await rotate(id, first, "next-2", at(DAY))

        await expect(rotate(id, first, "next-x", at(DAY + 1))).resolves.toEqual({
          outcome: "reused",
          user_id: "user_1",
        })
        const [row] = await service.listStaffAppSessions({ id })
        expect(row).toMatchObject({ revoked_reason: "reuse" })
        expect(row?.revoked_at).not.toBeNull()
        await expect(rotate(id, "next-2", "next-3", at(DAY + 2))).resolves.toEqual({
          outcome: "invalid",
        })
      })

      it("lets one of two simultaneous refreshes with the same token rotate", async () => {
        const { id, first } = await open()

        const outcomes = await Promise.all([
          rotate(id, first, "race-a", at(DAY)),
          rotate(id, first, "race-b", at(DAY)),
        ])

        expect(outcomes.filter((o) => o.outcome === "rotated")).toHaveLength(1)
      })

      it("refuses an expired session and a guessed token without ending anything", async () => {
        const expired = await open({ expires_at: at(-1000) })
        const live = await open()

        await expect(rotate(expired.id, expired.first, "n", now)).resolves.toEqual({
          outcome: "invalid",
        })
        await expect(rotate(live.id, "guess", "n", now)).resolves.toEqual({ outcome: "invalid" })
        const [row] = await service.listStaffAppSessions({ id: live.id })
        expect(row?.revoked_at).toBeNull()
      })
    })

    describe("ending and reading", () => {
      it("ends all but one, one, or all of a member's sessions; nobody else's", async () => {
        const a = await open({ user_id: "user_end" })
        const b = await open({ user_id: "user_end" })
        const c = await open({ user_id: "user_end" })
        const other = await open({ user_id: "user_other" })

        await expect(
          service.endSessions({ user_id: "user_end", reason: "end_others", except: a.id })
        ).resolves.toEqual(expect.arrayContaining([b.id, c.id]))
        await expect(service.openSession(a.id)).resolves.toMatchObject({ id: a.id })
        await expect(service.openSession(b.id)).resolves.toBeNull()
        await expect(service.openCount("user_end")).resolves.toBe(1)

        await expect(
          service.endSessions({ user_id: "user_end", reason: "logout", only: a.id })
        ).resolves.toEqual([a.id])
        await expect(service.openCount("user_end")).resolves.toBe(0)
        await expect(service.openSession(other.id)).resolves.toMatchObject({ id: other.id })
      })

      it("reads no open session once it expired", async () => {
        const { id } = await open({ expires_at: at(-1) })

        await expect(service.openSession(id)).resolves.toBeNull()
      })

      it("purges sessions ended more than thirty days ago only", async () => {
        const old = await open({ user_id: "user_purge", expires_at: at(-31 * DAY) })
        const recent = await open({ user_id: "user_purge" })
        await service.endSessions({ user_id: "user_purge", reason: "logout", only: recent.id })

        await service.purgeEnded(at(-30 * DAY))

        await expect(service.listStaffAppSessions({ id: old.id })).resolves.toHaveLength(0)
        await expect(service.listStaffAppSessions({ id: recent.id })).resolves.toHaveLength(1)
      })
    })

    // adr/0094 Ek 2026-12-11b: the one-step sign-in's handoffs
    describe("handoffs", () => {
      const MINUTE = 60 * 1000
      let handoffSeq = 0
      async function issue(fields: { expires_at?: Date } = {}) {
        handoffSeq += 1
        const hash = `handoff-hash-${String(handoffSeq)}`
        const id = await service.issueHandoff({
          id: `apphof_TEST${String(handoffSeq).padStart(10, "0")}`,
          handoff_hash: hash,
          user_id: "user_handoff",
          auth_identity_id: "authid_1",
          mfa_challenge: { id: "mfach_1", methods: ["totp"] },
          expires_at: fields.expires_at ?? at(MINUTE),
          now,
        })
        return { id, hash }
      }

      it("takes a handoff once, with the challenge it was made with", async () => {
        const { id, hash } = await issue()

        const both = await Promise.all([
          service.takeHandoff({ hash, now }),
          service.takeHandoff({ hash, now }),
        ])

        const taken = both.filter((row) => row !== null)
        expect(taken).toHaveLength(1)
        expect(taken[0]).toMatchObject({
          id,
          user_id: "user_handoff",
          mfa_challenge: { id: "mfach_1", methods: ["totp"] },
        })
        await expect(service.takeHandoff({ hash, now: at(1000) })).resolves.toBeNull()
      })

      it("takes no handoff past its minute", async () => {
        const { hash } = await issue()

        await expect(service.takeHandoff({ hash, now: at(MINUTE) })).resolves.toBeNull()
      })

      it("purges handoffs expired more than a day ago as the next one is made", async () => {
        const old = await issue({ expires_at: at(-DAY - MINUTE) })
        const recent = await issue({ expires_at: at(-MINUTE) })

        await issue()

        await expect(service.listStaffAppHandoffs({ id: old.id })).resolves.toHaveLength(0)
        await expect(service.listStaffAppHandoffs({ id: recent.id })).resolves.toHaveLength(1)
      })
    })
  },
})
