import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { signInLockClock } from "../../src/api/http/sign-in-lock"
import { anyStatus, makeMember } from "../helpers/staff"
import type { HttpClient } from "../helpers/staff"

jest.setTimeout(180 * 1000)

interface Answer {
  message?: string
  retry_after?: number
  token?: string
  mfa_challenge?: { id: string }
}

const MAIL_ENV = ["EMAIL_TRANSPORT", "MAILPIT_URL", "EMAIL_FROM"]

interface Sent {
  to: string
  subject: string
  text: string
  template: string
}

/** Mailpit's send endpoint (`POST /api/v1/send`) as the transport calls it; keeps what it was sent. */
async function startMailpit() {
  const messages: Sent[] = []
  let failures = 0
  let calls = 0
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      calls += 1
      if (failures > 0) {
        failures -= 1
        res.writeHead(500).end()
        return
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        To: { Email: string }[]
        Subject: string
        Text: string
        Headers: Record<string, string>
      }
      messages.push({
        to: body.To.map(({ Email }) => Email).join(","),
        subject: body.Subject,
        text: body.Text,
        template: body.Headers["X-Qt-Template"] ?? "",
      })
      res.writeHead(200, { "content-type": "application/json" }).end("{}")
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  return {
    messages,
    calls: () => calls,
    url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    failNext: () => {
      failures += 1
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve()
        })
      }),
  }
}

/**
 * adr/0091 Ek 2026-12-02 §4.3 on the control plane: a staff login guessed
 * from many addresses meets a lock per identity (ten failures free, then
 * 1, 5, 30 minutes), refused before the password is read; the member is
 * told once.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: Awaited<ReturnType<typeof startMailpit>>
    let address = 0

    beforeAll(async () => {
      fake = await startMailpit()
      Object.assign(process.env, {
        EMAIL_TRANSPORT: "mailpit",
        MAILPIT_URL: fake.url,
        EMAIL_FROM: "panel@quant.test",
      })
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    afterAll(async () => {
      // Blank, as the suite's setup leaves them
      for (const name of MAIL_ENV) {
        process.env[name] = ""
      }
      await fake.close()
    })

    /**
     * One sign-in from an address of its own, under its own limits: Medusa's
     * `trust proxy` (1) reads `req.ip` from the last `X-Forwarded-For` entry.
     * Were it not, the sixth try would meet the per-address limit (429
     * `errors.too_many_requests`), not the lock.
     */
    const signIn = (email: string, password: string) => {
      address += 1
      return http.post<Answer>(
        "/auth/user/emailpass",
        { email, password },
        { ...anyStatus, headers: { "x-forwarded-for": `198.51.100.${String(address % 250)}` } }
      )
    }

    async function lockOut(email: string): Promise<number[]> {
      const statuses: number[] = []
      for (let index = 0; index < 11; index++) {
        statuses.push((await signIn(email, `wrong-${randomUUID()}`)).status)
      }
      return statuses
    }

    const lockMails = (email: string) =>
      fake.messages.filter(
        ({ to, template }) => to.includes(email) && template === "cp.sign_in_lockout_notice"
      )
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
    /** Waits up to ten seconds for `done`. */
    async function until(done: () => boolean): Promise<void> {
      for (let tries = 0; tries < 100 && !done(); tries++) {
        await pause(100)
      }
    }

    it("locks after ten failures from different addresses and refuses the right password", async () => {
      const member = await makeMember(http, getContainer(), "readonly")

      expect(await lockOut(member.email)).toEqual(Array(11).fill(401))
      const refused = await signIn(member.email, member.password)
      const again = await signIn(member.email, member.password)

      expect(refused.status).toBe(429)
      expect(refused.data.message).toBe("cp.sign_in_lockout")
      expect(Number(refused.headers["retry-after"])).toBeGreaterThan(50)
      expect(Number(refused.headers["retry-after"])).toBeLessThanOrEqual(60)
      expect(refused.data.token).toBeUndefined()
      expect(again.status).toBe(429)
      expect(Number(again.headers["retry-after"])).toBeLessThanOrEqual(
        Number(refused.headers["retry-after"])
      )
      await until(() => lockMails(member.email).length >= 1)
      await pause(500)
      const told = lockMails(member.email)
      expect(told).toHaveLength(1)
      expect(told[0]?.subject).toMatch(/hesabınıza giriş deneniyor$/)
      expect(told[0]?.text).toMatch(/1 dakika durduruldu/)
    })

    it("counts an address without a login the same, and mails nobody", async () => {
      const email = `nobody-${randomUUID()}@quant.test`

      expect(await lockOut(email)).toEqual(Array(11).fill(401))
      const refused = await signIn(email, `wrong-${randomUUID()}`)

      expect(refused.status).toBe(429)
      expect(refused.data.message).toBe("cp.sign_in_lockout")
      await pause(1000)
      expect(lockMails(email)).toEqual([])
    })

    it("lets the right password in once the lock passes and starts over", async () => {
      const member = await makeMember(http, getContainer(), "readonly")
      await lockOut(member.email)
      const clock = jest.spyOn(signInLockClock, "now").mockReturnValue(Date.now() + 61_000)

      const passed = await signIn(member.email, member.password)
      // The count is cleared once the answer has gone
      await pause(300)
      const wrongAfter = await signIn(member.email, `wrong-${randomUUID()}`)

      expect(passed.status).toBe(200)
      expect(passed.data.mfa_challenge?.id).toEqual(expect.any(String))
      // Counted from nothing again: one failure locks nothing
      expect(wrongAfter.status).toBe(401)
      clock.mockRestore()
    })

    it("answers the same when the notice e-mail fails", async () => {
      const member = await makeMember(http, getContainer(), "readonly")
      const before = fake.calls()
      fake.failNext()

      expect(await lockOut(member.email)).toEqual(Array(11).fill(401))
      const refused = await signIn(member.email, member.password)
      // The send was tried and failed; nothing else changed
      await until(() => fake.calls() > before)
      const after = await signIn(member.email, member.password)

      expect(fake.calls()).toBe(before + 1)
      expect(lockMails(member.email)).toEqual([])
      expect(refused.status).toBe(429)
      expect(refused.data.message).toBe("cp.sign_in_lockout")
      expect(after.status).toBe(429)
    })
  },
})
