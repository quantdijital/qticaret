import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MAILBOX_PATHS } from "@qticaret/types/control-plane"
import type { MailboxView } from "@qticaret/types/control-plane"
import { DNS_FAKE_ENV } from "../../src/lib/domains/dns"
import { fakeMailboxProvider, resetMailboxSetup } from "../../src/lib/mailbox/env"
import { FAKE_MX_HOST } from "../../src/lib/mailbox/fake"
import { mailShop, relayEnv } from "../helpers/email"
import type { MailShop } from "../helpers/email"
import { ensureSigningKey, signedGet, signedPost } from "../helpers/fleet"
import { anyStatus, makeMember } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { auditRows, client, proved } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

relayEnv()
process.env["CP_MAILBOX_PROVIDER"] = "fake"
process.env["CP_MAILBOX_EXTRA_PRICE"] = "2500"

/** Each test's MX answers: `{ "<domain>": { mx: [...] } }`, read at each question. */
const mx: Record<string, { mx?: string[] }> = {}
const setMx = (domain: string, hosts: string[]) => {
  mx[domain] = { mx: hosts }
  process.env[DNS_FAKE_ENV] = JSON.stringify(mx)
}

/**
 * docs/27 M7: mailboxes on a shop's domain, kept at a provider (the fake
 * here). Signed calls only; turned on with a verified sender and an MX
 * that is not the forwarding's; as many as the package's
 * `mailboxes_included` and the paid requests; a password made by the
 * platform answered once, never kept; staff mark a request paid
 * (owner, step-up, audited).
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    let owner: Member

    beforeAll(async () => {
      resetMailboxSetup()
      owner = await makeMember(http, getContainer(), "owner")
      await ensureSigningKey(getContainer())
    })

    const viewOf = async (shop: MailShop): Promise<MailboxView | null> => {
      const path = MAILBOX_PATHS.mailboxes
      const answer = await http.get(path, {
        ...anyStatus,
        headers: signedGet(path, shop.id, shop.signer),
      })
      expect(answer.status).toBe(200)
      expect(answer.headers["cache-control"]).toBe("no-store")
      return (answer.data as { mailboxes: MailboxView | null }).mailboxes
    }

    const changeAs = (shop: MailShop, body: unknown): Promise<Answer> => {
      const path = MAILBOX_PATHS.mailboxes
      const raw = JSON.stringify(body)
      return http.post(path, raw, {
        ...anyStatus,
        headers: signedPost(path, shop.id, shop.signer, raw),
      })
    }

    const passwordOf = (answer: Answer) =>
      (answer.data as { password_once: string | null }).password_once

    it("refuses an unsigned call", async () => {
      const answer = await http.get(MAILBOX_PATHS.mailboxes, anyStatus)
      expect(answer.status).toBe(401)
    })

    it("turns mailboxes on, makes them within the package and answers a made password once", async () => {
      const shop = await mailShop(http, getContainer(), owner, { mailboxes: 2 })
      setMx(shop.domain, [FAKE_MX_HOST])
      expect(await viewOf(shop)).toMatchObject({
        domain: shop.domain,
        sender_ready: true,
        enabled: false,
        included: 2,
        used: 0,
        mailboxes: [],
      })
      expect((await changeAs(shop, { action: "enable" })).status).toBe(200)
      expect(fakeMailboxProvider().domains.has(shop.domain)).toBe(true)

      const made = await changeAs(shop, {
        action: "create",
        local_part: "ahmet",
        name: "Ahmet",
        password: null,
      })
      expect(made.status).toBe(200)
      const password = passwordOf(made)
      expect(password).toEqual(expect.any(String))
      expect(String(password).length).toBeGreaterThanOrEqual(20)
      expect(JSON.stringify(await viewOf(shop))).not.toContain(String(password))

      // A typed password never comes back
      const typed = ["typed", "pass", "word", "9"].join("-")
      const second = await changeAs(shop, {
        action: "create",
        local_part: "satis",
        name: "",
        password: typed,
      })
      expect(second.status).toBe(200)
      expect(passwordOf(second)).toBeNull()
      expect(JSON.stringify(second.data)).not.toContain(typed)

      const third = await changeAs(shop, {
        action: "create",
        local_part: "destek",
        name: "",
        password: null,
      })
      expect(third.status).toBe(409)
      expect(third.data).toMatchObject({ message: "mailbox.limit_reached" })

      const reserved = await changeAs(shop, {
        action: "create",
        local_part: "postmaster",
        name: "",
        password: null,
      })
      expect(reserved.data).toMatchObject({ message: "mailbox.reserved" })

      const view = await viewOf(shop)
      expect(view).toMatchObject({ enabled: true, mx_state: "ours", used: 2 })
      expect(view?.mailboxes.map((each) => each.address).sort()).toEqual([
        `ahmet@${shop.domain}`,
        `satis@${shop.domain}`,
      ])

      // Not empty: cannot be turned off; emptied, it can
      expect((await changeAs(shop, { action: "disable" })).data).toMatchObject({
        message: "mailbox.not_empty",
      })
      for (const mailbox of view?.mailboxes ?? []) {
        expect((await changeAs(shop, { action: "delete", mailbox_id: mailbox.id })).status).toBe(
          200
        )
      }
      expect((await changeAs(shop, { action: "disable" })).status).toBe(200)
      expect(fakeMailboxProvider().domains.has(shop.domain)).toBe(false)
    })

    it("does not turn on while the MX points at the forwarding", async () => {
      const shop = await mailShop(http, getContainer(), owner, { mailboxes: 1 })
      setMx(shop.domain, ["inbound-smtp.eu-central-1.amazonaws.com"])
      const answer = await changeAs(shop, { action: "enable" })
      expect(answer.status).toBe(409)
      expect(answer.data).toMatchObject({ message: "mailbox.mx_forwarding" })
      expect(await viewOf(shop)).toMatchObject({ enabled: false, mx_state: "forwarding" })
    })

    it("does not turn on before the sender is verified", async () => {
      const shop = await mailShop(http, getContainer(), owner, { mailboxes: 1, verified: false })
      const answer = await changeAs(shop, { action: "enable" })
      expect(answer.data).toMatchObject({ message: "mailbox.sender_not_ready" })
    })

    it("refuses a body outside the contract", async () => {
      const shop = await mailShop(http, getContainer(), owner, { mailboxes: 1 })
      const answer = await changeAs(shop, { action: "create", local_part: "Ahmet Bey" })
      expect(answer.status).toBe(400)
      expect(answer.data).toMatchObject({ message: "mailbox.invalid" })
    })

    it("adds a paid request's mailboxes once, by the owner with a step-up, audited", async () => {
      const shop = await mailShop(http, getContainer(), owner, { mailboxes: 0 })
      setMx(shop.domain, [FAKE_MX_HOST])
      expect((await changeAs(shop, { action: "enable" })).status).toBe(200)
      expect(
        (await changeAs(shop, { action: "create", local_part: "a", name: "", password: null })).data
      ).toMatchObject({ message: "mailbox.limit_reached" })

      const ordered = await changeAs(shop, {
        action: "order",
        count: 2,
        requested_by: "user_01owner",
      })
      expect(ordered.status).toBe(200)
      expect(
        (await changeAs(shop, { action: "order", count: 1, requested_by: null })).data
      ).toMatchObject({ message: "mailbox.order_pending" })
      expect((await viewOf(shop))?.pending_order).toMatchObject({ count: 2 })

      const listed = await call.get("/admin/cp/mailbox-orders?status=pending", owner)
      const order = (
        listed.data as { orders: { id: string; tenant_id: string; monthly_amount: number }[] }
      ).orders.find((each) => each.tenant_id === shop.id)
      expect(order?.monthly_amount).toBe(5000)

      const at = `/admin/cp/mailbox-orders/${String(order?.id)}`
      const body = { method: "bank_transfer", reference: "EFT 3011-0002" }
      // Without a step-up: refused
      expect((await call.post(`${at}/paid`, body, owner)).status).toBe(428)
      const paid = await call.post(`${at}/paid`, body, owner, await proved(http, owner))
      const twice = await call.post(`${at}/paid`, body, owner, await proved(http, owner))
      expect(paid.data).toMatchObject({ applied: true })
      expect(twice.data).toMatchObject({ applied: false })
      expect(await viewOf(shop)).toMatchObject({ extra: 2, pending_order: null })
      expect(
        (await changeAs(shop, { action: "create", local_part: "a", name: "", password: null }))
          .status
      ).toBe(200)

      const audit = await auditRows(getContainer(), {
        action: "POST /admin/cp/mailbox-orders/:id/paid",
        outcome: 200,
      })
      expect(audit.length).toBeGreaterThanOrEqual(1)
    })

    it("a cancelled paid request suspends the newest past it; a new payment opens it (M7 kalan 7)", async () => {
      const shop = await mailShop(http, getContainer(), owner, { mailboxes: 1 })
      setMx(shop.domain, [FAKE_MX_HOST])
      expect((await changeAs(shop, { action: "enable" })).status).toBe(200)
      const payFor = async (count: number): Promise<string> => {
        expect((await changeAs(shop, { action: "order", count, requested_by: null })).status).toBe(
          200
        )
        const listed = await call.get("/admin/cp/mailbox-orders?status=pending", owner)
        const id = (listed.data as { orders: { id: string; tenant_id: string }[] }).orders.find(
          (each) => each.tenant_id === shop.id
        )?.id
        const at = `/admin/cp/mailbox-orders/${String(id)}`
        const body = { method: "bank_transfer", reference: "EFT 3011-0003" }
        const paid = await call.post(`${at}/paid`, body, owner, await proved(http, owner))
        expect(paid.data).toMatchObject({ applied: true })
        return at
      }
      const first = await payFor(1)
      for (const local of ["eski", "yeni"]) {
        const made = await changeAs(shop, {
          action: "create",
          local_part: local,
          name: "",
          password: null,
        })
        expect(made.status).toBe(200)
      }
      const cancelled = await call.post(
        `${first}/cancel`,
        { note: "iade" },
        owner,
        await proved(http, owner)
      )
      expect(cancelled.data).toMatchObject({ applied: true })
      const after = await viewOf(shop)
      const byAddress = (view: MailboxView | null, local: string) =>
        view?.mailboxes.find((each) => each.address === `${local}@${shop.domain}`)
      expect(byAddress(after, "eski")).toMatchObject({ status: "active" })
      expect(byAddress(after, "yeni")).toMatchObject({
        status: "suspended",
        suspended_reason: "over_quota",
      })
      // Never deleted: still at the provider, stopped
      expect(fakeMailboxProvider().mailboxes.get(`yeni@${shop.domain}`)?.active).toBe(false)

      await payFor(1)
      expect(byAddress(await viewOf(shop), "yeni")).toMatchObject({
        status: "active",
        suspended_reason: null,
      })
      expect(fakeMailboxProvider().mailboxes.get(`yeni@${shop.domain}`)?.active).toBe(true)
    })
  },
})
