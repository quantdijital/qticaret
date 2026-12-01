import { randomUUID } from "node:crypto"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import { setUpTotp } from "../helpers/mfa"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront } from "../helpers/storefront"

jest.setTimeout(120 * 1000)

interface SignIn {
  token: string
  verification_required?: boolean
}

const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as {
    actor_id?: string
    auth_identity_id?: string
  }

/**
 * A login with no customer behind it (2026-12-01, the owner's storefront
 * sign-in): a staff member's own address, or a sign-up cut off between the
 * login and its account. With the address confirmed and the password
 * right, Medusa signs it in with an empty actor, and every customer route
 * answers 401; the storefront opens the account with that key
 * (`POST /store/customers`, the e-mail from the login) and refreshes it.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

    /** Reads what the mailbox would get for `event` at `email` (the event bus). */
    const mailed = (event: string, email: string, field: "code" | "token") => {
      const bus = getContainer().resolve(Modules.EVENT_BUS)
      let deliver: (value: string) => void = () => undefined
      const received = new Promise<string>((resolve) => {
        deliver = resolve
      })
      bus.subscribe(
        event,
        ({ data }: { data: unknown }) => {
          const sent = data as Record<string, string | undefined>
          const value = sent[field]
          if (sent["entity_id"] === email && value) {
            deliver(value)
          }
          return Promise.resolve()
        },
        { subscriberId: `${event}-${randomUUID()}` }
      )
      return received
    }

    const signIn = async (email: string, password: string) =>
      (await http.post<SignIn>("/auth/customer/emailpass", { email, password })).data

    /** The address confirmed in the login's own session, as the storefront does. */
    const confirmAddress = async (email: string, password: string) => {
      const first = await signIn(email, password)
      expect(first.verification_required).toBe(true)
      const code = mailed("auth.verification_requested", email, "code")
      await http.post(
        "/auth/verification/request",
        { entity_id: email, entity_type: "email" },
        { headers: bearer(first.token) }
      )
      const confirmed = await settle(
        http.post(
          "/auth/verification/confirm",
          { code: await code },
          { headers: bearer(first.token) }
        )
      )
      expect(confirmed.status).toBe(200)
    }

    /** The storefront's account opening (`lib/account/complete.ts`): the account, then the refresh. */
    const openAccount = async (token: string, headers: Record<string, string>) => {
      const opened = await settle(
        http.post<{ customer?: { email: string } }>(
          "/store/customers",
          // The client's address is never taken: the login's is
          { email: `baska-${randomUUID()}@example.com` },
          { headers: { ...headers, ...bearer(token) } }
        )
      )
      const refreshed = await settle(
        http.post<SignIn>("/auth/token/refresh", {}, { headers: bearer(token) })
      )
      return { opened, refreshed }
    }

    it("a staff member's address: confirmed, signed in with no customer, opened on sign-in", async () => {
      const store = await createStorefront(getContainer())
      const staff = await createAdminUser(http, getContainer())

      // Sign-up refuses the address: the login (the staff member's identity) exists
      const register = await settle(
        http.post<{ message?: string }>("/auth/customer/emailpass/register", {
          email: staff.email,
          password: staff.password,
        })
      )
      expect(register.status).toBe(401)
      expect(register.data.message).toMatch(/exist/i)

      await confirmAddress(staff.email, staff.password)

      // The owner's log: the sign-in answers 200 with a key that names no customer ...
      const second = await signIn(staff.email, staff.password)
      expect(second.verification_required).toBeUndefined()
      expect(claimsOf(second.token).actor_id).toBe("")
      // ... and every customer route refuses it
      const me = await settle(
        http.get("/store/customers/me", { headers: { ...store.headers, ...bearer(second.token) } })
      )
      expect(me.status).toBe(401)

      // The fix: the account opened with that key, in the login's address
      const { opened, refreshed } = await openAccount(second.token, store.headers)
      expect(opened.status).toBe(200)
      expect(opened.data.customer?.email).toBe(staff.email)
      const actor = claimsOf(refreshed.data.token).actor_id
      expect(actor).toMatch(/^cus_/)
      const after = await settle(
        http.get<{ customer: { id: string; email: string } }>("/store/customers/me", {
          headers: { ...store.headers, ...bearer(refreshed.data.token) },
        })
      )
      expect(after.status).toBe(200)
      expect(after.data.customer.email).toBe(staff.email)

      // The staff sign-in is the same identity and keeps its user
      const identity = await getContainer()
        .resolve(Modules.AUTH)
        .retrieveAuthIdentity(claimsOf(second.token).auth_identity_id ?? "")
      expect(identity.app_metadata?.["user_id"]).toBe(staff.userId)
      expect(identity.app_metadata?.["customer_id"]).toBe(actor)
      // A later sign-in names the customer at once
      expect(claimsOf((await signIn(staff.email, staff.password)).token).actor_id).toBe(actor)
    })

    it("a sign-up cut off before its account: reset, confirmed, opened on sign-in", async () => {
      const store = await createStorefront(getContainer())
      const email = `yarim-${randomUUID()}@example.com`
      // The login only: `POST /store/customers` never ran
      await http.post("/auth/customer/emailpass/register", { email, password: randomUUID() })

      // The forgotten password reset through the mailed link: it works with no customer
      const resetToken = mailed("auth.password_reset", email, "token")
      await http.post("/auth/customer/emailpass/reset-password", { identifier: email })
      const password = randomUUID()
      const updated = await settle(
        http.post(
          "/auth/customer/emailpass/update",
          { password },
          { headers: bearer(await resetToken) }
        )
      )
      expect(updated.status).toBe(200)
      // A token's time is in seconds: the sign-in comes after the change's
      await new Promise((resolve) => setTimeout(resolve, 1_100))

      await confirmAddress(email, password)
      const signedIn = await signIn(email, password)
      expect(claimsOf(signedIn.token).actor_id).toBe("")

      const { opened, refreshed } = await openAccount(signedIn.token, store.headers)
      expect(opened.status).toBe(200)
      expect(opened.data.customer?.email).toBe(email)
      const me = await settle(
        http.get("/store/customers/me", {
          headers: { ...store.headers, ...bearer(refreshed.data.token) },
        })
      )
      expect(me.status).toBe(200)
    })

    it("an unconfirmed address gains nothing: the account opens, the sign-in still names nobody", async () => {
      const store = await createStorefront(getContainer())
      // Someone registers with another person's address and never sees its code
      const victim = `kurban-${randomUUID()}@example.com`
      const password = randomUUID()
      await http.post("/auth/customer/emailpass/register", { email: victim, password })
      const attempt = await signIn(victim, password)
      expect(attempt.verification_required).toBe(true)

      const { refreshed } = await openAccount(attempt.token, store.headers)
      // The refresh stays behind the confirmation: no customer in the key
      expect(refreshed.data.verification_required).toBe(true)
      expect(claimsOf(refreshed.data.token).actor_id ?? "").toBe("")
      const me = await settle(
        http.get("/store/customers/me", {
          headers: { ...store.headers, ...bearer(refreshed.data.token) },
        })
      )
      expect(me.status).toBe(401)
    })

    it("a staff member with 2FA: the shop sign-in never names a customer past the second step", async () => {
      const store = await createStorefront(getContainer())
      const staff = await createAdminUser(http, getContainer())
      await setUpTotp(http, staff)
      await confirmAddress(staff.email, staff.password)

      const pending = (
        await http.post<SignIn & { mfa_required?: boolean }>("/auth/customer/emailpass", {
          email: staff.email,
          password: staff.password,
        })
      ).data
      expect(pending.mfa_required).toBe(true)
      expect(claimsOf(pending.token).actor_id ?? "").toBe("")

      // Called around the storefront: whatever the account opening does, the refresh stays behind 2FA
      const { refreshed } = await openAccount(pending.token, store.headers)
      expect(claimsOf(refreshed.data.token).actor_id ?? "").toBe("")
      const me = await settle(
        http.get("/store/customers/me", {
          headers: { ...store.headers, ...bearer(refreshed.data.token) },
        })
      )
      expect(me.status).toBe(401)
    })

    it("a login unlinked on purpose is not given a customer again", async () => {
      const store = await createStorefront(getContainer())
      const email = `ayrik-${randomUUID()}@example.com`
      const password = randomUUID()
      await http.post("/auth/customer/emailpass/register", { email, password })
      await confirmAddress(email, password)
      const signedIn = await signIn(email, password)
      // A wholesale take-over's leftover, or a closed account's login kept for staff
      const auth = getContainer().resolve(Modules.AUTH)
      const identityId = claimsOf(signedIn.token).auth_identity_id ?? ""
      const identity = await auth.retrieveAuthIdentity(identityId)
      await auth.updateAuthIdentities({
        id: identityId,
        app_metadata: { ...(identity.app_metadata ?? {}), customer_id: null },
      })

      const { opened, refreshed } = await openAccount(signedIn.token, store.headers)
      expect(opened.status).toBeGreaterThanOrEqual(400)
      expect(claimsOf(refreshed.data.token).actor_id ?? "").toBe("")
      const kept = await auth.retrieveAuthIdentity(identityId)
      expect(kept.app_metadata?.["customer_id"]).toBeNull()
    })
  },
})
