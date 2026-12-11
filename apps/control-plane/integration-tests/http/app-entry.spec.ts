import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { signRequest } from "@qticaret/server-kit"
import type { Ed25519Signer } from "@qticaret/server-kit"
import {
  APP_ENTRY_CODE_INVALID,
  APP_ENTRY_CODE_TTL_MS,
  APP_ENTRY_PATHS,
  STAFF_DIRECTORY_VERSION,
} from "@qticaret/types/control-plane"
import { entryCodeStore } from "../../src/lib/app-entry/code-store"
import { auditKeyOf, directoryEmailHash, entryCodeHash } from "../../src/lib/app-entry/email-hash"
import { provisioningIn, tenantsIn } from "../../src/workflows/modules"
import { shopKey } from "../helpers/fleet"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { auditRows, freshSlug, makeTenant } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

// The gate is on for this file: the staff app's two origins (read on every request)
const APP_ORIGINS = ["capacitor://localhost", "https://localhost"] as const
process.env["STAFF_APP_ORIGINS"] = APP_ORIGINS.join(",")

const DIRECTORY = "/tenant-api/v1/staff-directory"
const MIN_MS = 490

// test-utils' `api` is axios: PUT and OPTIONS besides the shared client's methods
type Client = HttpClient & {
  put<T = Record<string, unknown>>(url: string, body: unknown, config?: object): Promise<Answer<T>>
  options<T = Record<string, unknown>>(url: string, config?: object): Promise<Answer<T>>
}

/**
 * adr/0094 Ek 2026-12-11 §5: the staff app's entry gate. A shop reports
 * its staff's e-mails, signed; the control plane keeps only their keyed
 * hashes. Anyone may ask for a code: the answer is one and the same for
 * an address no open shop reported, after the same minimum time; only a
 * reported address gets a code (mailed: here e-mail is off, so a test
 * code is put where the gate keeps them). A right code lists the shops,
 * once; a wrong, expired or used one answers one and the same 400. The
 * gate answers the app's origins only, and counts per e-mail.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as Client
    let operator: Member

    beforeAll(async () => {
      operator = await makeMember(http, getContainer(), "operator")
    })

    const freshEmail = (name: string) => `${name}.${freshSlug("p")}@atolye.test`

    /** An open shop the fake provisioner "runs" on `port`, with its signing key. */
    const openShop = async (port: number) => {
      const made = await makeTenant(http, operator)
      const now = new Date()
      await provisioningIn(getContainer()).createProvisioningRuns([
        {
          tenant_id: made.id,
          kind: "create",
          status: "succeeded",
          provider: "fake",
          port,
          started_at: now,
          finished_at: now,
          heartbeat_at: now,
        },
      ])
      await tenantsIn(getContainer()).updateTenants({ id: made.id, status: "active" })
      return { id: made.id, slug: made.slug, signer: await shopKey(getContainer(), made.id) }
    }

    const reportBody = (tenantId: string, emails: string[], sentAt = new Date()) =>
      JSON.stringify({
        version: STAFF_DIRECTORY_VERSION,
        tenant_id: tenantId,
        sent_at: sentAt.toISOString(),
        emails,
      })

    /** A signed PUT of this exact body, as the shop's hourly job sends it. */
    const report = (
      shop: { id: string; signer: Ed25519Signer },
      body: string,
      headers: Record<string, string> = signedPut(shop, body)
    ) => http.put<{ message?: string }>(DIRECTORY, body, { ...anyStatus, headers })

    const signedPut = (shop: { id: string; signer: Ed25519Signer }, body: string) => ({
      ...signRequest({
        method: "PUT",
        path: DIRECTORY,
        tenantId: shop.id,
        body,
        signer: shop.signer,
      }),
      "content-type": "application/json",
    })

    const timed = async <T>(call: () => Promise<Answer<T>>) => {
      const startedAt = Date.now()
      const answer = await call()
      return { ...answer, ms: Date.now() - startedAt }
    }

    const askCode = (email: string, origin?: string) =>
      timed(() =>
        http.post(
          APP_ENTRY_PATHS.code,
          { email },
          {
            ...anyStatus,
            headers: origin === undefined ? {} : { origin },
          }
        )
      )

    const listShops = (email: string, code: string) =>
      timed(() =>
        http.post<{ shops?: { code: string; name: string; panel_url: string }[] }>(
          APP_ENTRY_PATHS.shops,
          { email, code },
          anyStatus
        )
      )

    /** A code put where the gate keeps them, as a mailed one would be (e-mail is off here). */
    const plantCode = async (email: string, code: string, ttlMs = APP_ENTRY_CODE_TTL_MS) => {
      const emailHash = directoryEmailHash(email)
      await entryCodeStore().put(emailHash, entryCodeHash(emailHash, code), ttlMs)
    }

    const auditOf = (action: string, email: string) =>
      auditRows(getContainer(), { action, resource_id: auditKeyOf(directoryEmailHash(email)) }, 0)

    /**
     * The gate's rows once written: the code request's work and every audit
     * write run after the answer (PR #736 review D1), so a row may land a
     * moment later. Waits up to three seconds for `count` rows.
     */
    const rowsOnce = async (action: string, email: string, count: number) => {
      for (let i = 0; i < 30; i++) {
        const rows = await auditOf(action, email)
        if (rows.length >= count) {
          return rows
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      return auditOf(action, email)
    }

    const codeSent = (email: string) => rowsOnce("cp.app_entry.code_sent", email, 1)

    it("keeps a signed report's set, refusing a bad signature, another shop's id and an older set", async () => {
      const shop = await openShop(9271)
      const other = await openShop(9272)
      const email = freshEmail("sahip")

      const body = reportBody(shop.id, [email])
      const stored = await report(shop, body)
      expect([stored.status, stored.data]).toEqual([200, { stored: true }])
      expect(stored.headers["cache-control"]).toBe("no-store")

      // The same headers over other bytes: the signature covers the body
      const tampered = await report(
        shop,
        reportBody(shop.id, [email, freshEmail("yabanci")]),
        signedPut(shop, body)
      )
      expect([tampered.status, tampered.data.message]).toEqual([401, "signature.invalid"])
      // Another shop's key over this shop's id: no key of this shop's by that kid
      const crossed = await report(
        shop,
        body,
        signedPut({ id: shop.id, signer: other.signer }, body)
      )
      expect([crossed.status, crossed.data.message]).toEqual([401, "signature.invalid"])
      // Signed by the other shop, naming this one: only the signer's own set
      const wrongTenant = await report(other, reportBody(shop.id, []))
      expect([wrongTenant.status, wrongTenant.data.message]).toEqual([
        403,
        "staff_directory.wrong_tenant",
      ])
      const stale = await report(shop, reportBody(shop.id, [], new Date(Date.now() - 6 * 60_000)))
      expect([stale.status, stale.data.message]).toEqual([400, "staff_directory.stale"])
      const malformed = await report(shop, JSON.stringify({ tenant_id: shop.id, emails: [] }))
      expect([malformed.status, malformed.data.message]).toEqual([400, "staff_directory.invalid"])

      // A set read before the held one never replaces it
      const older = await report(shop, reportBody(shop.id, [], new Date(Date.now() - 60_000)))
      expect([older.status, older.data.message]).toEqual([409, "staff_directory.out_of_order"])

      // The held set still names the address: a right code lists the shop
      await plantCode(email, "246810")
      const listed = await listShops(email, "246810")
      expect(listed.status).toBe(200)
      expect(listed.data.shops?.map((row) => row.code)).toEqual([shop.slug])
    })

    it("answers a reported and an unknown address alike, sending a code to the reported one only", async () => {
      const shop = await openShop(9273)
      const known = freshEmail("calisan")
      const unknown = freshEmail("kimse")
      expect((await report(shop, reportBody(shop.id, [known]))).status).toBe(200)

      const forKnown = await askCode(known)
      const forUnknown = await askCode(unknown)
      for (const answer of [forKnown, forUnknown]) {
        expect([answer.status, answer.data]).toEqual([202, { sent: true }])
        expect(answer.headers["cache-control"]).toBe("no-store")
        expect(answer.ms).toBeGreaterThanOrEqual(MIN_MS)
      }
      // Behind the same answer: a code for the shop's staff only, audited by a keyed name
      expect(await codeSent(known)).toHaveLength(1)
      expect(await codeSent(unknown)).toHaveLength(0)
      const rows = await codeSent(known)
      expect(JSON.stringify(rows)).not.toContain(known)

      // A malformed body is refused before anything is read
      for (const body of [{}, { email: "x" }, { email: known, extra: 1 }]) {
        const answer = await http.post(APP_ENTRY_PATHS.code, body, anyStatus)
        expect(answer.status).toBe(400)
      }
    })

    it("lists the shops for a right code once; a wrong, expired, used or never-sent code answers alike", async () => {
      const first = await openShop(9274)
      const second = await openShop(9275)
      const email = freshEmail("ortak")
      expect((await report(first, reportBody(first.id, [email]))).status).toBe(200)
      // The address as another shop typed it: the same person
      expect((await report(second, reportBody(second.id, [email.toUpperCase()]))).status).toBe(200)

      await plantCode(email, "135790")
      const wrong = await listShops(email, "135791")
      const right = await listShops(email, "135790")
      expect(right.status).toBe(200)
      expect(right.headers["cache-control"]).toBe("no-store")
      const shops = right.data.shops ?? []
      expect(shops.map((row) => row.code).sort()).toEqual([first.slug, second.slug].sort())
      for (const row of shops) {
        expect(row.name).toBe("Atölye Bıçak")
        expect(row.panel_url).toMatch(/^https?:\/\//)
      }
      const used = await listShops(email, "135790")

      await plantCode(email, "112233", 1)
      await new Promise((resolve) => setTimeout(resolve, 50))
      const expired = await listShops(email, "112233")
      const never = await listShops(freshEmail("hic"), "135790")

      for (const answer of [wrong, used, expired, never]) {
        expect([answer.status, answer.data]).toEqual([
          400,
          { type: "invalid_data", message: APP_ENTRY_CODE_INVALID },
        ])
        expect(answer.ms).toBeGreaterThanOrEqual(MIN_MS)
      }
    })

    it("drops a code after five tries, the right one too", async () => {
      const shop = await openShop(9276)
      const email = freshEmail("deneme")
      expect((await report(shop, reportBody(shop.id, [email]))).status).toBe(200)
      await plantCode(email, "975310")
      for (let i = 0; i < 5; i++) {
        expect((await listShops(email, `00000${String(i)}`)).status).toBe(400)
      }
      expect((await listShops(email, "975310")).data).toEqual({
        type: "invalid_data",
        message: APP_ENTRY_CODE_INVALID,
      })
      // PR #736 review D2: four misses and the burning one audited by a keyed name; the try
      // after it found no code (logged only)
      const missed = await rowsOnce("cp.app_entry.code_missed", email, 5)
      expect(missed.map((row) => (row.changes as { miss?: string } | null)?.miss).sort()).toEqual([
        "burned",
        "wrong",
        "wrong",
        "wrong",
        "wrong",
      ])
    })

    it("stops listing a shop once its next report leaves the address out", async () => {
      const shop = await openShop(9277)
      const email = freshEmail("ayrilan")
      expect((await report(shop, reportBody(shop.id, [email]))).status).toBe(200)
      const stay = freshEmail("kalan")
      expect((await report(shop, reportBody(shop.id, [stay]))).status).toBe(200)

      await askCode(email)
      expect(await codeSent(email)).toHaveLength(0)
      await plantCode(email, "864200")
      const listed = await listShops(email, "864200")
      expect([listed.status, listed.data]).toEqual([200, { shops: [] }])
    })

    it("sends one e-mail at most three codes an hour, the same 429 known or not", async () => {
      const shop = await openShop(9278)
      const known = freshEmail("sik")
      expect((await report(shop, reportBody(shop.id, [known]))).status).toBe(200)
      for (const email of [known, freshEmail("bilinmeyen")]) {
        const statuses: number[] = []
        for (let i = 0; i < 4; i++) {
          statuses.push((await askCode(email)).status)
        }
        expect(statuses).toEqual([202, 202, 202, 429])
      }
      // The per-address limits (20 codes an hour, 30 tries in 15 minutes) are
      // a hundred times larger under this suite's relaxed limits; unit-tested
      // in src/api/http/__tests__/app-entry.unit.spec.ts
    })

    it("lets App Review in with its fixed code, mailing nothing, every other address as before", async () => {
      const shop = await openShop(9279)
      const reviewer = freshEmail("inceleme")
      const staff = freshEmail("personel")
      expect((await report(shop, reportBody(shop.id, [reviewer, staff]))).status).toBe(200)
      // A made-up code: only its hash is configured (adr/0094 Ek §8)
      const fixed = "314159"
      process.env["APP_REVIEW_EMAIL"] = reviewer
      process.env["APP_REVIEW_CODE_HASH"] = entryCodeHash(directoryEmailHash(reviewer), fixed)
      try {
        // The fixed code waits only once a code is asked for
        expect((await listShops(reviewer, fixed)).status).toBe(400)
        const asked = await askCode(reviewer)
        expect([asked.status, asked.data]).toEqual([202, { sent: true }])
        expect(asked.ms).toBeGreaterThanOrEqual(MIN_MS)
        expect(await rowsOnce("cp.app_entry.review_code_kept", reviewer, 1)).toHaveLength(1)
        expect(await codeSent(reviewer)).toHaveLength(0)

        const wrong = await listShops(reviewer, "271828")
        expect([wrong.status, wrong.data]).toEqual([
          400,
          { type: "invalid_data", message: APP_ENTRY_CODE_INVALID },
        ])
        const right = await listShops(reviewer, fixed)
        expect(right.status).toBe(200)
        expect(right.data.shops?.map((row) => row.code)).toEqual([shop.slug])
        const rows = await rowsOnce("cp.app_entry.review_shops_listed", reviewer, 1)
        expect(rows).toHaveLength(1)
        expect(JSON.stringify(rows)).not.toContain(fixed)
        expect(await rowsOnce("cp.app_entry.code_missed", reviewer, 1)).toHaveLength(1)
        // Used up: the next sign-in asks again
        expect((await listShops(reviewer, fixed)).status).toBe(400)

        // Another address: a mailed code as always; the fixed one opens nothing
        await askCode(staff)
        expect(await codeSent(staff)).toHaveLength(1)
        expect((await listShops(staff, fixed)).status).toBe(400)
      } finally {
        delete process.env["APP_REVIEW_EMAIL"]
        delete process.env["APP_REVIEW_CODE_HASH"]
      }
    })

    it("answers the app's origins only, its preflight itself, and nothing while off", async () => {
      const email = freshEmail("koken")
      for (const origin of APP_ORIGINS) {
        const allowed = await askCode(email, origin)
        expect(allowed.status).toBe(202)
        expect(allowed.headers["access-control-allow-origin"]).toBe(origin)
        expect(allowed.headers["access-control-allow-credentials"]).toBeUndefined()
      }
      const preflight = await http.options(APP_ENTRY_PATHS.shops, {
        ...anyStatus,
        headers: {
          origin: APP_ORIGINS[0],
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type",
        },
      })
      expect(preflight.status).toBe(204)
      expect(preflight.headers["access-control-allow-origin"]).toBe(APP_ORIGINS[0])
      expect(preflight.headers["access-control-allow-methods"]).toBe("POST")

      for (const origin of ["https://evil.example", "null", "http://localhost"]) {
        const refused = await http.post(
          APP_ENTRY_PATHS.shops,
          { email, code: "123456" },
          {
            ...anyStatus,
            headers: { origin },
          }
        )
        expect(refused.status).toBe(403)
        expect(refused.headers["access-control-allow-origin"]).toBeUndefined()
      }

      // Unset: the gate is off, as an unknown path
      delete process.env["STAFF_APP_ORIGINS"]
      try {
        const off = await http.post(APP_ENTRY_PATHS.code, { email }, anyStatus)
        expect(off.status).toBe(404)
      } finally {
        process.env["STAFF_APP_ORIGINS"] = APP_ORIGINS.join(",")
      }
    })
  },
})
