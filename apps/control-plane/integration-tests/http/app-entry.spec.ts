import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import type { IncomingMessage, Server, ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  MemoryNonceStore,
  parsePublicKeys,
  signRequest,
  solveChallenge,
  verifySignedRequest,
} from "@qticaret/server-kit"
import type { Challenge, Ed25519Signer } from "@qticaret/server-kit"
import {
  APP_ENTRY_PATHS,
  APP_ENTRY_SIGN_IN_FAILED,
  SHOP_APP_SIGN_IN_PATH,
  STAFF_DIRECTORY_VERSION,
} from "@qticaret/types/control-plane"
import { APP_ENTRY_PROOF_TEST_BITS } from "../../src/api/http/app-entry-proof"
import { auditKeyOf, directoryEmailHash } from "../../src/lib/app-entry/email-hash"
import { publishedKeys } from "../../src/lib/vault/signing"
import { provisioningIn, tenantsIn } from "../../src/workflows/modules"
import { ensureSigningKey, shopKey } from "../helpers/fleet"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { auditRows, freshSlug, makeTenant } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

// The gate is on for this file: the staff app's two origins (read on every request)
const APP_ORIGINS = ["capacitor://localhost", "https://localhost"] as const
process.env["STAFF_APP_ORIGINS"] = APP_ORIGINS.join(",")

const DIRECTORY = "/tenant-api/v1/staff-directory"
const MIN_MS = 1_490
const PASSWORD = `pw ${randomUUID()}`

// test-utils' `api` is axios: PUT and OPTIONS besides the shared client's methods
type Client = HttpClient & {
  put<T = Record<string, unknown>>(url: string, body: unknown, config?: object): Promise<Answer<T>>
  options<T = Record<string, unknown>>(url: string, config?: object): Promise<Answer<T>>
}
interface SignInAnswer {
  shops?: {
    code: string
    name: string
    panel_url: string
    handoff: string
    mfa_required: boolean
  }[]
  message?: string
}

/**
 * adr/0094 Ek 2026-12-11b: the staff app's one-step sign-in. A shop reports
 * its staff's e-mails, signed; the control plane keeps only their keyed
 * hashes. An e-mail and a password: each shop that reported the address is
 * asked (here a small server standing in for the shop's internal route,
 * checking the control plane's signature as the shop does); those that said
 * yes are listed with their handoff. Anything else answers one and the same
 * 401 after the same minimum time.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as Client
    let operator: Member
    let fakeShop: Server
    let shopBase = ""
    // What the fake shop answers per tenant; what it was asked
    const behaviour = new Map<string, "yes" | "mfa" | "no" | "down">()
    const asked: { tenant: string; body: unknown; verified: boolean }[] = []

    const answerShop = async (req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = []
      for await (const chunk of req) {
        chunks.push(chunk as Buffer)
      }
      const body = Buffer.concat(chunks)
      const keys = parsePublicKeys((await publishedKeys(getContainer())).env_value, "keys")
      const check = await verifySignedRequest(
        { method: req.method ?? "", path: req.url ?? "", headers: req.headers, body },
        { publicKey: (kid) => keys.get(kid), nonces: new MemoryNonceStore() }
      )
      const tenant = String(req.headers["x-qt-tenant"] ?? "")
      asked.push({ tenant, body: JSON.parse(body.toString("utf8")), verified: check.ok })
      const mode = behaviour.get(tenant) ?? "no"
      res.setHeader("content-type", "application/json")
      if (!check.ok || req.url !== SHOP_APP_SIGN_IN_PATH) {
        res.writeHead(401).end(JSON.stringify({ message: "signature.invalid" }))
      } else if (mode === "down") {
        res.writeHead(503).end("{}")
      } else if (mode === "no") {
        res.writeHead(401).end(JSON.stringify({ message: "staff_app.sign_in_failed" }))
      } else {
        const handoff = `qth1.${"h".repeat(43)}`
        res.writeHead(200).end(JSON.stringify({ handoff, mfa_required: mode === "mfa" }))
      }
    }

    beforeAll(async () => {
      operator = await makeMember(http, getContainer(), "operator")
      await ensureSigningKey(getContainer())
      fakeShop = createServer((req, res) => {
        void answerShop(req, res)
      })
      // A port the test policy allows for a shop on this machine (9200–9299)
      await new Promise<void>((resolve) => fakeShop.listen(9288, "127.0.0.1", resolve))
      shopBase = `http://127.0.0.1:${String((fakeShop.address() as AddressInfo).port)}`
    })

    afterAll(async () => {
      await new Promise((resolve) => fakeShop.close(resolve))
    })

    const freshEmail = (name: string) => `${name}.${freshSlug("p")}@atolye.test`

    /** An open shop the fake provisioner "runs" on `port`, asked at the fake shop server. */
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
      await tenantsIn(getContainer()).updateTenants({
        id: made.id,
        status: "active",
        api_base_url: shopBase,
      })
      return { id: made.id, slug: made.slug, signer: await shopKey(getContainer(), made.id) }
    }

    const reportBody = (tenantId: string, emails: string[], sentAt = new Date()) =>
      JSON.stringify({
        version: STAFF_DIRECTORY_VERSION,
        tenant_id: tenantId,
        sent_at: sentAt.toISOString(),
        emails,
      })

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

    /** A signed PUT of this exact body, as the shop's hourly job sends it. */
    const report = (
      shop: { id: string; signer: Ed25519Signer },
      body: string,
      headers: Record<string, string> = signedPut(shop, body)
    ) => http.put<{ message?: string }>(DIRECTORY, body, { ...anyStatus, headers })

    /**
     * A gate request as the app sends it: the first answer asks a proof of
     * work (428, a challenge bound to this client), solved and sent again;
     * `ms` times the proven request alone.
     */
    const provenPost = async (body: unknown, headers: Record<string, string> = {}) => {
      const first = await http.post<SignInAnswer & { challenge?: Challenge }>(
        APP_ENTRY_PATHS.signIn,
        body,
        { ...anyStatus, headers }
      )
      const challenge = first.data.challenge
      if (first.status !== 428 || !challenge) {
        return { ...first, ms: 0, asked: false }
      }
      const proof = `${challenge.token}.${solveChallenge(challenge.salt, challenge.bits)}`
      const startedAt = Date.now()
      const answer = await http.post<SignInAnswer>(APP_ENTRY_PATHS.signIn, body, {
        ...anyStatus,
        headers: { ...headers, "x-challenge": proof },
      })
      return { ...answer, ms: Date.now() - startedAt, asked: true }
    }

    const signIn = (email: string, password = PASSWORD, origin?: string) =>
      provenPost({ email, password }, origin === undefined ? {} : { origin })

    /** The gate's audit rows (written after the answer): waits up to three seconds for `count`. */
    const rowsOnce = async (action: string, email: string, count: number) => {
      const read = () =>
        auditRows(getContainer(), { action, resource_id: auditKeyOf(directoryEmailHash(email)) }, 0)
      for (let i = 0; i < 30; i++) {
        const rows = await read()
        if (rows.length >= count) {
          return rows
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      return read()
    }

    it("keeps a signed report's set, refusing a bad signature, another shop's id and an older set", async () => {
      const shop = await openShop(9271)
      const other = await openShop(9272)
      const email = freshEmail("sahip")
      behaviour.set(shop.id, "yes")

      const body = reportBody(shop.id, [email])
      const stored = await report(shop, body)
      expect([stored.status, stored.data]).toEqual([200, { stored: true }])
      const tampered = await report(
        shop,
        reportBody(shop.id, [email, freshEmail("yabanci")]),
        signedPut(shop, body)
      )
      expect([tampered.status, tampered.data.message]).toEqual([401, "signature.invalid"])
      const wrongTenant = await report(other, reportBody(shop.id, []))
      expect(wrongTenant.status).toBe(403)
      const older = await report(shop, reportBody(shop.id, [], new Date(Date.now() - 60_000)))
      expect([older.status, older.data.message]).toEqual([409, "staff_directory.out_of_order"])

      // The held set still names the address: its shop is asked and signs it in
      const signed = await signIn(email)
      expect(signed.status).toBe(200)
      expect(signed.data.shops?.map((row) => row.code)).toEqual([shop.slug])
    })

    it("signs one shop in straight away: its handoff, the password sent to it signed only", async () => {
      const shop = await openShop(9273)
      const email = freshEmail("tek")
      behaviour.set(shop.id, "yes")
      expect((await report(shop, reportBody(shop.id, [email]))).status).toBe(200)
      asked.length = 0

      const answer = await signIn(email)
      expect(answer.status).toBe(200)
      expect(answer.headers["cache-control"]).toBe("no-store")
      expect(answer.data.shops).toEqual([
        expect.objectContaining({
          code: shop.slug,
          handoff: `qth1.${"h".repeat(43)}`,
          mfa_required: false,
        }),
      ])
      expect(asked).toEqual([
        { tenant: shop.id, body: { email, password: PASSWORD }, verified: true },
      ])
      const rows = await rowsOnce("cp.app_entry.signed_in", email, 1)
      expect(rows).toHaveLength(1)
      expect(JSON.stringify(rows)).not.toContain(email)
      expect(JSON.stringify(rows)).not.toContain(PASSWORD)
    })

    it("lists the shops whose password matched, each with its 2FA need; the others are left out", async () => {
      const first = await openShop(9274)
      const second = await openShop(9275)
      const third = await openShop(9276)
      const email = freshEmail("ortak")
      behaviour.set(first.id, "yes")
      behaviour.set(second.id, "mfa")
      behaviour.set(third.id, "no")
      for (const shop of [first, second, third]) {
        // The address as another shop typed it: the same person
        const typed = shop === second ? email.toUpperCase() : email
        expect((await report(shop, reportBody(shop.id, [typed]))).status).toBe(200)
      }
      // An address already another shop's staff is counted in the report's audit row
      const updates = async (tenantId: string) =>
        (await auditRows(getContainer(), {
          action: "cp.staff_directory.updated",
          resource_id: tenantId,
        })) as unknown as { changes: { shared?: number } }[]
      expect((await updates(first.id))[0]?.changes.shared).toBe(0)
      expect((await updates(third.id))[0]?.changes.shared).toBe(1)
      const answer = await signIn(email)
      expect(answer.status).toBe(200)
      const byCode = new Map(answer.data.shops?.map((row) => [row.code, row.mfa_required]))
      expect(byCode).toEqual(
        new Map([
          [first.slug, false],
          [second.slug, true],
        ])
      )
    })

    it("answers an unknown address, a wrong password and a shop that is down alike", async () => {
      const shop = await openShop(9277)
      const down = await openShop(9278)
      const email = freshEmail("yanlis")
      const downEmail = freshEmail("kapali")
      behaviour.set(shop.id, "no")
      behaviour.set(down.id, "down")
      expect((await report(shop, reportBody(shop.id, [email]))).status).toBe(200)
      expect((await report(down, reportBody(down.id, [downEmail]))).status).toBe(200)

      for (const answer of [
        await signIn(freshEmail("kimse")),
        await signIn(email, "yanlis-sifre"),
        await signIn(downEmail),
      ]) {
        expect([answer.status, answer.data.message]).toEqual([401, APP_ENTRY_SIGN_IN_FAILED])
        expect(answer.ms).toBeGreaterThanOrEqual(MIN_MS)
      }
      expect(await rowsOnce("cp.app_entry.sign_in_missed", email, 1)).toHaveLength(1)

      // A malformed body is refused before anything is asked
      for (const body of [
        {},
        { email },
        { email, password: "" },
        { email, password: "x", extra: 1 },
      ]) {
        expect((await provenPost(body)).status).toBe(400)
      }
    })

    it("asks a proof of work first, bound to the client and good once", async () => {
      const shop = await openShop(9283)
      const email = freshEmail("kanit")
      behaviour.set(shop.id, "yes")
      expect((await report(shop, reportBody(shop.id, [email]))).status).toBe(200)
      asked.length = 0
      const body = { email, password: PASSWORD }

      const bare = await http.post<{ message?: string; challenge?: Challenge }>(
        APP_ENTRY_PATHS.signIn,
        body,
        anyStatus
      )
      expect([bare.status, bare.data.message]).toEqual([428, "fraud.challenge_required"])
      // The integration tests' difficulty (app-entry-proof.ts); 21 bits once deployed
      expect(bare.data.challenge?.bits).toBe(APP_ENTRY_PROOF_TEST_BITS)
      if (!bare.data.challenge) {
        throw new Error("no challenge asked")
      }
      const challenge = bare.data.challenge
      const proof = `${challenge.token}.${solveChallenge(challenge.salt, challenge.bits)}`
      const send = (value: string) =>
        http.post<SignInAnswer>(APP_ENTRY_PATHS.signIn, body, {
          ...anyStatus,
          headers: { "x-challenge": value },
        })

      // Nothing was asked of any shop before the proof
      expect(asked).toHaveLength(0)
      expect((await send(`${challenge.token}.0`)).status).toBe(428)
      expect((await send(proof)).status).toBe(200)
      // Once only
      expect((await send(proof)).status).toBe(428)
      expect(asked).toHaveLength(1)
    })

    it("stops asking a shop once its next report leaves the address out", async () => {
      const shop = await openShop(9279)
      const email = freshEmail("ayrilan")
      behaviour.set(shop.id, "yes")
      expect((await report(shop, reportBody(shop.id, [email]))).status).toBe(200)
      expect((await report(shop, reportBody(shop.id, [freshEmail("kalan")]))).status).toBe(200)
      asked.length = 0
      expect((await signIn(email)).status).toBe(401)
      expect(asked).toHaveLength(0)
    })

    it("answers the app's origins only, its preflight itself, and nothing while off", async () => {
      const email = freshEmail("koken")
      for (const origin of APP_ORIGINS) {
        const allowed = await signIn(email, PASSWORD, origin)
        expect(allowed.status).toBe(401)
        expect(allowed.headers["access-control-allow-origin"]).toBe(origin)
        expect(allowed.headers["access-control-allow-credentials"]).toBeUndefined()
      }
      const preflight = await http.options(APP_ENTRY_PATHS.signIn, {
        ...anyStatus,
        headers: {
          origin: APP_ORIGINS[0],
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type, x-challenge",
        },
      })
      expect(preflight.status).toBe(204)
      expect(preflight.headers["access-control-allow-origin"]).toBe(APP_ORIGINS[0])
      expect(preflight.headers["access-control-allow-headers"]).toContain("x-challenge")

      for (const origin of ["https://evil.example", "null", "http://localhost"]) {
        const refused = await signIn(email, PASSWORD, origin)
        expect(refused.status).toBe(403)
        expect(refused.headers["access-control-allow-origin"]).toBeUndefined()
      }

      delete process.env["STAFF_APP_ORIGINS"]
      try {
        expect((await signIn(email)).status).toBe(404)
      } finally {
        process.env["STAFF_APP_ORIGINS"] = APP_ORIGINS.join(",")
      }
    })
  },
})
