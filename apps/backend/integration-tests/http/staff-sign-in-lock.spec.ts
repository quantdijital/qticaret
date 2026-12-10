import { randomUUID } from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeMail } from "@qticaret/testing"
import type { FakeMail } from "@qticaret/testing"
import { resetClientIpSecret } from "../../src/api/http/client-ip"
import { signInLockClock } from "../../src/api/http/sign-in-lock"
import { BASE_BITS } from "../../src/lib/security/challenge"
import { CLIENT_IP_HEADERS, signClientIp } from "../../src/lib/security/client-ip"
import { createAdminUser } from "../helpers/admin"
import { freshChallenge } from "../helpers/challenge"
import { eventually } from "../helpers/eventually"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(240 * 1000)

interface Refusal {
  message?: string
  retry_after?: number
  token?: string
}

// Read lazily by `clientIp`: each try comes from an address of its own, as a botnet's would
const SECRET = `storefront-ip-${randomUUID()}`
process.env["STOREFRONT_IP_SECRET"] = SECRET

const signedAs = (ip: string): Record<string, string> => {
  const time = Math.floor(Date.now() / 1000)
  return {
    [CLIENT_IP_HEADERS.ip]: ip,
    [CLIENT_IP_HEADERS.time]: String(time),
    [CLIENT_IP_HEADERS.signature]: signClientIp(SECRET, ip, time),
  }
}

const MAIL_ENV = ["EMAIL_TRANSPORT", "RESEND_API_KEY", "RESEND_BASE_URL", "EMAIL_FROM"]

/**
 * adr/0091 Ek 2026-12-02 §4.3: a staff login guessed from many addresses
 * meets a lock per identity (ten failures free, then 1, 5, 30 minutes),
 * refused before the password is read, and its owner is told once.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeMail
    let address = 0

    beforeAll(async () => {
      resetClientIpSecret()
      fake = await startFakeMail()
      Object.assign(process.env, {
        EMAIL_TRANSPORT: "resend",
        RESEND_API_KEY: fake.apiKey,
        RESEND_BASE_URL: fake.url,
        EMAIL_FROM: "bildirim@platform.example",
      })
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    afterAll(async () => {
      for (const name of MAIL_ENV) {
        Reflect.deleteProperty(process.env, name)
      }
      await fake.close()
    })

    /** One sign-in from an address of its own (each under its own rate limits). */
    const signIn = (email: string, password: string, actor: "user" | "customer" = "user") => {
      address += 1
      return settle(
        http.post<Refusal>(
          `/auth/${actor}/emailpass`,
          { email, password },
          {
            headers: {
              // Past ten tries for one address the proof of work is harder
              ...freshChallenge(actor === "user" ? "staff_login" : "login", BASE_BITS + 2),
              ...signedAs(`198.51.100.${String(address % 250)}`),
            },
          }
        )
      )
    }

    /** Eleven wrong passwords: ten free, the eleventh sets the first lock. */
    async function lockOut(email: string, actor: "user" | "customer" = "user"): Promise<number[]> {
      const statuses: number[] = []
      for (let index = 0; index < 11; index++) {
        statuses.push((await signIn(email, `wrong-${randomUUID()}`, actor)).status)
      }
      return statuses
    }

    const lockMails = (email: string) =>
      fake.messages.filter(
        ({ to, template }) => to.includes(email) && template === "staff_sign_in_locked"
      )

    it("locks after ten failures from different addresses and refuses the right password (429, Retry-After)", async () => {
      const owner = await createAdminUser(http, getContainer())

      expect(await lockOut(owner.email)).toEqual(Array(11).fill(401))
      const refused = await signIn(owner.email, owner.password)
      const again = await signIn(owner.email, owner.password)

      expect(refused.status).toBe(429)
      expect(Number(refused.headers["retry-after"])).toBeGreaterThan(50)
      expect(Number(refused.headers["retry-after"])).toBeLessThanOrEqual(60)
      expect(refused.data.message).toBe("staff.sign_in_lockout")
      expect(refused.data.retry_after).toBe(Number(refused.headers["retry-after"]))
      expect(refused.data.token).toBeUndefined()
      // Refused tries do not extend the lock
      expect(again.status).toBe(429)
      expect(Number(again.headers["retry-after"])).toBeLessThanOrEqual(
        Number(refused.headers["retry-after"])
      )

      // The owner is told once, in Turkish, when and for how long
      const told = await eventually(
        () => Promise.resolve(lockMails(owner.email)),
        (found) => found.length >= 1
      )
      expect(told[0]?.subject).toMatch(/hesabınıza giriş deneniyor$/)
      expect(`${told[0]?.text ?? ""} ${told[0]?.html ?? ""}`).toMatch(/1 dakika durduruldu/)
    })

    it("counts an address without a login the same, and mails nobody", async () => {
      const email = `nobody-${randomUUID()}@example.com`

      expect(await lockOut(email)).toEqual(Array(11).fill(401))
      const refused = await signIn(email, `wrong-${randomUUID()}`)

      expect(refused.status).toBe(429)
      expect(refused.data.message).toBe("staff.sign_in_lockout")
      expect(Number(refused.headers["retry-after"])).toBeLessThanOrEqual(60)
      await new Promise((resolve) => setTimeout(resolve, 1000))
      expect(lockMails(email)).toEqual([])
    })

    it("lets the right password in once the lock passes, starts over, and steps up only after it", async () => {
      const owner = await createAdminUser(http, getContainer())
      await lockOut(owner.email)
      const start = Date.now()
      const clock = jest.spyOn(signInLockClock, "now")

      // A wrong password after the first lock: the next step, five minutes
      clock.mockReturnValue(start + 61_000)
      expect((await signIn(owner.email, `wrong-${randomUUID()}`)).status).toBe(401)
      const second = await signIn(owner.email, owner.password)
      expect(second.status).toBe(429)
      expect(Number(second.headers["retry-after"])).toBeGreaterThan(240)

      clock.mockReturnValue(start + 61_000 + 301_000)
      const passed = await signIn(owner.email, owner.password)
      // The count is cleared once the answer has gone
      await new Promise((resolve) => setTimeout(resolve, 300))
      const wrongAfter = await signIn(owner.email, `wrong-${randomUUID()}`)
      const rightAfter = await signIn(owner.email, owner.password)

      expect(passed.status).toBe(200)
      expect(passed.data.token).toEqual(expect.any(String))
      // Counted from nothing again: one failure locks nothing
      expect(wrongAfter.status).toBe(401)
      expect(rightAfter.status).toBe(200)
      // One notice a day, however often it locks
      await eventually(
        () => Promise.resolve(lockMails(owner.email)),
        (found) => found.length >= 1
      )
      await new Promise((resolve) => setTimeout(resolve, 1000))
      expect(lockMails(owner.email)).toHaveLength(1)
    })

    it("counts a shopper's sign-in with a staff address too: the same login answers there", async () => {
      const owner = await createAdminUser(http, getContainer())

      expect(await lockOut(owner.email, "customer")).toEqual(Array(11).fill(401))
      const shopper = await signIn(owner.email, owner.password, "customer")
      const staff = await signIn(owner.email, owner.password)

      expect(shopper.status).toBe(429)
      expect(shopper.data.message).toBe("errors.too_many_requests")
      expect(staff.status).toBe(429)
      expect(staff.data.message).toBe("staff.sign_in_lockout")
    })

    it("refuses an escaped sign-in path, which would pass the checks mounted on the plain one", async () => {
      const owner = await createAdminUser(http, getContainer())

      for (const path of ["/auth/%75ser/emailpass", "/auth/user/emailpas%73"]) {
        const answer = await settle(
          http.post<Refusal>(path, { email: owner.email, password: owner.password })
        )
        expect(answer.status).toBe(400)
        expect(answer.data.token).toBeUndefined()
      }
    })

    it("answers the same when the notice e-mail fails", async () => {
      const owner = await createAdminUser(http, getContainer())
      // The first send fails; the outbox may send it again later
      fake.failNext(500)

      expect(await lockOut(owner.email)).toEqual(Array(11).fill(401))
      const refused = await signIn(owner.email, owner.password)
      await new Promise((resolve) => setTimeout(resolve, 1000))
      const after = await signIn(owner.email, owner.password)

      expect(refused.status).toBe(429)
      expect(refused.data.message).toBe("staff.sign_in_lockout")
      // The lock stands as it was
      expect(after.status).toBe(429)
      expect(Number(after.headers["retry-after"])).toBeLessThanOrEqual(
        Number(refused.headers["retry-after"])
      )
    })
  },
})
